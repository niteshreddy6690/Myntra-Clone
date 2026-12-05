const mongoose = require("mongoose");
const Order = require("../models/Order");
const ReturnRequest = require("../models/ReturnRequest");
const ApiError = require("../utils/ApiError");
const inventory = require("./inventoryServices");
const couponService = require("./couponServices");
const refunds = require("./refundServices");

const { RETURN_REASONS } = ReturnRequest;

// Allowed fulfillment moves. Cancellation is only possible before shipping.
const TRANSITIONS = {
  ordered: ["packed", "cancelled"],
  packed: ["shipped", "cancelled"],
  shipped: ["delivered"],
  delivered: [],
  cancelled: [],
};
const CANCELLABLE = ["ordered", "packed"];

const returnWindowMs = () => {
  const days = Number(process.env.RETURN_WINDOW_DAYS);
  return (Number.isFinite(days) && days > 0 ? days : 14) * 24 * 60 * 60 * 1000;
};

const isObjectId = (value) => typeof value === "string" && mongoose.isValidObjectId(value);

// Orders created before fulfillment tracking only have the orderStatus timeline.
const currentStatus = (order) => {
  if (order.fulfillmentStatus) return order.fulfillmentStatus;
  const timeline = order.orderStatus || [];
  return timeline.length ? timeline[timeline.length - 1].type : "ordered";
};

const deliveredAt = (order) => {
  if (order.deliveredAt) return new Date(order.deliveredAt);
  const entry = [...(order.orderStatus || [])].reverse().find((status) => status.type === "delivered");
  return entry && entry.date ? new Date(entry.date) : null;
};

const canReturn = (order, now = new Date()) => {
  if (order.paymentStatus !== "completed" || currentStatus(order) !== "delivered") return false;
  const delivered = deliveredAt(order);
  return Boolean(delivered) && now.getTime() <= delivered.getTime() + returnWindowMs();
};

const setStatus = (order, status, actor, note) => {
  const at = new Date();
  order.fulfillmentStatus = status;
  order.statusHistory.push({ status, at, actor, note });
  order.orderStatus.push({ type: status, date: at, isCompleted: true });
};

const withTransaction = async (work) => {
  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      result = await work(session);
    });
  } finally {
    await session.endSession();
  }
  return result;
};

// Money paid for an order line, after product, sale and coupon discounts.
const linePaidMinor = (item) =>
  item.lineTotalMinor !== undefined && item.lineTotalMinor !== null
    ? item.lineTotalMinor
    : Math.round(item.payablePrice * 100) * item.purchasedQty;

// Refund for returning some units. The last unit takes the remainder, so a full
// return refunds exactly what was paid for the line.
const refundForUnits = (item, quantity) => {
  const refundedQty = item.refundedQty || 0;
  if (refundedQty + quantity > item.purchasedQty) throw new ApiError(409, "Those units were already refunded");
  const paid = linePaidMinor(item);
  if (refundedQty + quantity === item.purchasedQty) return paid - (item.refundedMinor || 0);
  return Math.floor((paid * quantity) / item.purchasedQty);
};

const placedOrder = (order) => {
  if (!order) throw new ApiError(404, "Order not found");
  if (order.paymentStatus !== "completed") throw new ApiError(409, "This order has not been placed");
  return order;
};

// After the transaction commits, hand the refund to the provider. Failures are retried by the sweep.
const sendRefund = async (refund) => {
  if (!refund || refund.status !== "requested") return refund;
  try {
    return await refunds.submitRefund(refund._id);
  } catch (err) {
    console.error("Refund will be retried by the sweep:", err.name, String(refund._id));
    return refund;
  }
};

const cancelOrder = async (orderId, { userId, actor, reason = "customer_request" } = {}) => {
  if (!isObjectId(String(orderId))) throw new ApiError(400, "Invalid order");
  const result = await withTransaction(async (session) => {
    const filter = userId ? { _id: orderId, user: userId } : { _id: orderId };
    const order = placedOrder(await Order.findOne(filter).session(session));
    const status = currentStatus(order);
    if (status === "cancelled") return { order, refund: null };
    if (!CANCELLABLE.includes(status)) {
      throw new ApiError(409, "This order has already shipped. You can request a return after delivery");
    }
    await inventory.restockLines(inventory.linesFromItems(order.items),
      { reason: "cancellation", orderId: order._id, actor }, session);
    await couponService.releaseCoupon(order, session, { includeRedeemed: true });
    const remaining = refunds.paidMinor(order) - (order.refundedMinor || 0);
    const refund = remaining > 0
      ? await refunds.recordRefund(order, { amountMinor: remaining, reason: "cancellation" }, session)
      : null;
    setStatus(order, "cancelled", actor, reason);
    order.orderCancelledAt = new Date();
    order.orderCancelReason = reason;
    await order.save({ session });
    return { order, refund };
  });
  return { order: result.order, refund: await sendRefund(result.refund) };
};

const updateStatus = async (orderId, { status, carrier, trackingNumber, note, actor }) => {
  if (!isObjectId(String(orderId))) throw new ApiError(400, "Invalid order");
  if (!Object.keys(TRANSITIONS).includes(status)) throw new ApiError(400, "Unknown status");
  if (status === "cancelled") return cancelOrder(orderId, { actor, reason: note || "cancelled_by_store" });
  if (status === "shipped") {
    for (const [label, value] of [["carrier", carrier], ["trackingNumber", trackingNumber]]) {
      if (typeof value !== "string" || !value.trim() || value.length > 60) {
        throw new ApiError(400, `${label} is required to ship an order`);
      }
    }
  }
  if (note !== undefined && (typeof note !== "string" || note.length > 300)) {
    throw new ApiError(400, "Note must be text of at most 300 characters");
  }
  const order = await withTransaction(async (session) => {
    const current = placedOrder(await Order.findById(orderId).session(session));
    const from = currentStatus(current);
    if (from === status) return current;
    if (!TRANSITIONS[from].includes(status)) {
      throw new ApiError(409, `An order that is ${from} cannot become ${status}`);
    }
    if (status === "shipped") {
      current.shipment = { carrier: carrier.trim(), trackingNumber: trackingNumber.trim(), shippedAt: new Date() };
    }
    if (status === "delivered") current.deliveredAt = new Date();
    setStatus(current, status, actor, note);
    return current.save({ session });
  });
  return { order };
};

const parseReturnItems = (items, comment) => {
  if (!Array.isArray(items) || !items.length || items.length > 20) {
    throw new ApiError(400, "Choose the items to return");
  }
  const seen = new Set();
  for (const item of items) {
    if (!item || !isObjectId(item.itemId)) throw new ApiError(400, "Invalid item");
    if (seen.has(item.itemId)) throw new ApiError(400, "Each item may appear once");
    seen.add(item.itemId);
    if (!Number.isSafeInteger(item.quantity) || item.quantity < 1) throw new ApiError(400, "Invalid quantity");
    if (!RETURN_REASONS.includes(item.reason)) {
      throw new ApiError(400, `Reason must be one of: ${RETURN_REASONS.join(", ")}`);
    }
  }
  if (comment !== undefined && (typeof comment !== "string" || comment.length > 500)) {
    throw new ApiError(400, "Comment must be text of at most 500 characters");
  }
};

const requestReturn = async (orderId, userId, { items, comment } = {}, now = new Date()) => {
  if (!isObjectId(String(orderId))) throw new ApiError(400, "Invalid order");
  parseReturnItems(items, comment);
  return withTransaction(async (session) => {
    const order = placedOrder(await Order.findOne({ _id: orderId, user: userId }).session(session));
    if (currentStatus(order) !== "delivered") throw new ApiError(409, "Returns open once the order is delivered");
    if (!canReturn(order, now)) throw new ApiError(409, "The return window for this order has closed");
    for (const { itemId, quantity } of items) {
      const line = order.items.id(itemId);
      if (!line) throw new ApiError(404, "Item not found in this order");
      if ((line.returnQty || 0) + quantity > line.purchasedQty) {
        throw new ApiError(409, "Return quantity exceeds what can still be returned");
      }
      line.returnQty = (line.returnQty || 0) + quantity;
    }
    await order.save({ session });
    const [request] = await ReturnRequest.create([{
      orderId: order._id,
      user: userId,
      items: items.map(({ itemId, quantity, reason }) => ({ orderItemId: itemId, quantity, reason })),
      comment,
      history: [{ status: "requested", at: now, actor: userId }],
    }], { session });
    return request;
  });
};

// Admin review: approve, reject, or receive (inspect, restock and refund).
const reviewReturn = async (returnId, { action, adminNote, restock = {}, actor }) => {
  if (!isObjectId(String(returnId))) throw new ApiError(400, "Invalid return");
  if (!["approve", "reject", "receive"].includes(action)) throw new ApiError(400, "Unknown action");
  if (adminNote !== undefined && (typeof adminNote !== "string" || adminNote.length > 500)) {
    throw new ApiError(400, "Note must be text of at most 500 characters");
  }
  if (typeof restock !== "object" || restock === null || Array.isArray(restock)) {
    throw new ApiError(400, "restock must map order item ids to true or false");
  }
  const result = await withTransaction(async (session) => {
    const request = await ReturnRequest.findById(returnId).session(session);
    if (!request) throw new ApiError(404, "Return not found");
    const allowedFrom = { approve: ["requested"], reject: ["requested", "approved"], receive: ["approved"] };
    if (!allowedFrom[action].includes(request.status)) {
      throw new ApiError(409, `A ${request.status} return cannot be ${action}d`);
    }
    const order = await Order.findById(request.orderId).session(session);
    if (!order) throw new ApiError(404, "Order not found");
    let refund = null;
    if (action === "reject") {
      for (const item of request.items) {
        const line = order.items.id(item.orderItemId);
        if (line) line.returnQty = Math.max(0, (line.returnQty || 0) - item.quantity);
      }
      request.status = "rejected";
    } else if (action === "approve") {
      request.status = "approved";
    } else {
      let amountMinor = 0;
      const restockable = [];
      for (const item of request.items) {
        const line = order.items.id(item.orderItemId);
        if (!line) throw new ApiError(409, "Returned item no longer matches the order");
        const amount = refundForUnits(line, item.quantity);
        line.refundedQty = (line.refundedQty || 0) + item.quantity;
        line.refundedMinor = (line.refundedMinor || 0) + amount;
        amountMinor += amount;
        item.restocked = restock[String(item.orderItemId)] === true;
        if (item.restocked && line.variantId) {
          restockable.push({ variantId: String(line.variantId), quantity: item.quantity });
        }
      }
      await inventory.restockLines(restockable, { reason: "return", orderId: order._id, actor }, session);
      if (amountMinor > 0) {
        refund = await refunds.recordRefund(order,
          { amountMinor, reason: "return", returnId: request._id }, session);
        request.refundId = refund._id;
      }
      request.status = "received";
    }
    if (adminNote !== undefined) request.adminNote = adminNote;
    request.history.push({ status: request.status, at: new Date(), actor });
    await order.save({ session });
    await request.save({ session });
    return { request, refund };
  });
  return { request: result.request, refund: await sendRefund(result.refund) };
};

module.exports = {
  TRANSITIONS, CANCELLABLE, currentStatus, canReturn, linePaidMinor, refundForUnits, returnWindowMs,
  cancelOrder, updateStatus, requestReturn, reviewReturn,
};
