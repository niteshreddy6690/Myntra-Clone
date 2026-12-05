const mongoose = require("mongoose");
const Order = require("../models/Order");
const catchAsync = require("../utils/catchAsync");
const ApiError = require("../utils/ApiError");
const fulfillment = require("../services/fulfillmentServices");
const orderView = require("../services/orderViewServices");

const createOrder = catchAsync(async (req, res) => {
  throw new ApiError(410, "Orders are created only through verified payment checkout");
});

const getOrders = catchAsync(async (req, res) => {
  const orders = await Order.find({
    user: req.user.id,
    // Orders from the verified checkout flow carry razorpayOrderId; show them only
    // once paid. Older orders created before that flow are always shown.
    $or: [{ razorpayOrderId: { $exists: false } }, { paymentStatus: "completed" }],
  })
    .select("_id paymentStatus orderStatus fulfillmentStatus shipment deliveredAt items createdAt")
    .populate({
      path: "items.productId",
      model: "Product",
      populate: {
        path: "reviews",
        model: "Review",
      },
    })
    .sort("-updatedAt");
  const now = new Date();
  res.status(200).json({
    orders: orders.map((order) => {
      const status = fulfillment.currentStatus(order);
      return {
        ...order.toObject(),
        status,
        canCancel: order.paymentStatus === "completed" && fulfillment.CANCELLABLE.includes(status),
        canReturn: fulfillment.canReturn(order, now),
      };
    }),
  });
});

const RANGES = { "30d": 30, "6m": 183, "1y": 365 };

// Paginated item cards for "All orders", with search by brand or product name and a time filter.
const listOrderCards = catchAsync(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(20, Math.max(1, parseInt(req.query.limit, 10) || 5));
  const q = String(req.query.q || "").trim().slice(0, 60).toLowerCase();
  const filter = {
    user: req.user.id,
    $or: [{ razorpayOrderId: { $exists: false } }, { paymentStatus: "completed" }],
  };
  if (RANGES[req.query.range]) filter.createdAt = { $gte: new Date(Date.now() - RANGES[req.query.range] * 86400000) };
  const orders = await Order.find(filter).sort({ createdAt: -1 })
    .select("items orderStatus fulfillmentStatus paymentStatus createdAt")
    .populate({ path: "items.productId", select: "brand description images" }).lean();
  let cards = await orderView.orderCards(orders);
  if (q) cards = cards.filter((c) => `${c.brand} ${c.name}`.toLowerCase().includes(q));
  res.status(200).json({ total: cards.length, page, limit, cards: cards.slice((page - 1) * limit, page * limit) });
});

const ownedOrderId = (req) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new ApiError(400, "Invalid order");
  return req.params.id;
};

const getOrder = catchAsync(async (req, res) => {
  const id = ownedOrderId(req);
  const order = await Order.findOne({ _id: id, user: req.user.id, paymentStatus: { $ne: "pending" } });
  if (!order) throw new ApiError(404, "Order not found");
  res.status(200).json(await orderView.orderView(order));
});

const cancelOrder = catchAsync(async (req, res) => {
  const { order, refund } = await fulfillment.cancelOrder(ownedOrderId(req), {
    userId: req.user.id, actor: req.user.id, reason: "customer_request",
  });
  res.status(200).json({
    status: fulfillment.currentStatus(order),
    refund: refund ? { amountMinor: refund.amountMinor, status: refund.status } : null,
  });
});

const requestReturn = catchAsync(async (req, res) => {
  const request = await fulfillment.requestReturn(ownedOrderId(req), req.user.id, {
    items: req.body && req.body.items,
    comment: req.body && req.body.comment,
  });
  res.status(201).json(request);
});

module.exports = {
  listOrderCards, createOrder, getOrders, getOrder, cancelOrder, requestReturn };
