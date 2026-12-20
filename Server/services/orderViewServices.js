const Product = require("../models/Product");
const ProductSize = require("../models/ProductSize");
const Refund = require("../models/Refund");
const ReturnRequest = require("../models/ReturnRequest");
const fulfillment = require("./fulfillmentServices");

const rupees = (minor) => Math.round(minor || 0) / 100;
const titleCase = (text) => String(text || "").replace(/\b[a-z]/g, (c) => c.toUpperCase());

const lastEvent = (order, type) =>
  [...(order.orderStatus || [])].reverse().find((event) => event.type === type);

// "Card ending 1420", "UPI", "HDFC netbanking": never the full card or UPI id.
const describeMethod = (method = {}) => {
  if (method.method === "card") {
    const name = [method.bank, method.network].filter(Boolean).join(" ") || "card";
    return method.last4 ? `${name} card ending ${method.last4}` : `${name} card`;
  }
  if (method.method === "upi") return "UPI";
  if (method.method === "netbanking") return method.bank ? `${method.bank} net banking` : "Net banking";
  if (method.method === "wallet") return method.wallet ? `${titleCase(method.wallet)} wallet` : "Wallet";
  return "original payment method";
};

const REFUND_STATUS = {
  requested: "Refund initiated",
  pending: "Refund in progress",
  processed: "Refund credited",
  failed: "Refund delayed",
  manual: "Refund being processed",
};

const refundView = (refund, order) => ({
  id: refund._id,
  amount: rupees(refund.amountMinor),
  reason: refund.reason,
  status: refund.status,
  statusText: REFUND_STATUS[refund.status] || "Refund in progress",
  initiatedAt: refund.createdAt,
  creditedAt: refund.processedAt || null,
  destination: `Added to ${describeMethod(order.paymentMethod)}`,
  // Refunds usually reach the customer 5-7 working days after the provider accepts them.
  expectedBy: refund.status === "processed" ? null
    : new Date(new Date(refund.createdAt).getTime() + 7 * 24 * 60 * 60 * 1000),
  bankReference: refund.bankReference || null,
});

// The headline card for one item: the most recent thing that happened to it.
const itemStatus = (item, order, refunds, returns) => {
  const itemReturns = returns.filter((ret) => ret.items.some((i) => String(i.orderItemId) === String(item._id)));
  const itemRefunds = refunds.filter((refund) => refund.reason === "cancellation" ||
    itemReturns.some((ret) => String(ret.refundId) === String(refund._id)));
  const latestRefund = itemRefunds[0];
  if (latestRefund) {
    const credited = latestRefund.status === "processed";
    return {
      code: credited ? "refunded" : "refund_pending",
      title: credited ? "Refund got credited on" : "Refund initiated on",
      at: credited ? latestRefund.processedAt : latestRefund.createdAt,
    };
  }
  const openReturn = itemReturns.find((ret) => ["requested", "approved"].includes(ret.status));
  if (openReturn) {
    return {
      code: `return_${openReturn.status}`,
      title: openReturn.status === "approved" ? "Return approved on" : "Return requested on",
      at: openReturn.updatedAt,
    };
  }
  const status = fulfillment.currentStatus(order);
  const event = lastEvent(order, status);
  const titles = {
    ordered: "Order placed on", packed: "Packed on", shipped: "Shipped on",
    delivered: "Delivered on", cancelled: "Cancelled on",
  };
  return { code: status, title: titles[status] || "Ordered on", at: event ? event.date : order.createdAt };
};

// Customer view of one order. Only fields the customer should see, ready to display.
const orderView = async (order) => {
  const [refunds, returns, products, sizeEntries] = await Promise.all([
    Refund.find({ orderId: order._id, user: order.user }).sort({ createdAt: -1 }).lean(),
    ReturnRequest.find({ orderId: order._id, user: order.user }).sort({ createdAt: -1 }).lean(),
    // Older order lines may not have catalog snapshots; use the current identity and size entry.
    Product.find({ _id: { $in: order.items.map((item) => item.productId).filter(Boolean) } })
      .select("brand name description").lean(),
    ProductSize.find({ _id: { $in: order.items.map((item) => item.variantId).filter(Boolean) } })
      .populate("variantId").lean(),
  ]);
  const productById = new Map(products.map((product) => [String(product._id), product]));
  const sizeById = new Map(sizeEntries.map((entry) => [String(entry._id), entry]));
  const status = fulfillment.currentStatus(order);
  const paidMinor = order.amountMinor ?? Math.round((order.totalAmount || 0) * 100);
  const originalMinor = Math.round((order.originalTotal || 0) * 100) || paidMinor;
  const couponMinor = order.couponDiscountMinor || 0;

  return {
    id: order._id,
    placedAt: order.createdAt,
    status,
    canCancel: order.paymentStatus === "completed" && fulfillment.CANCELLABLE.includes(status),
    canReturn: fulfillment.canReturn(order),
    shipment: order.shipment && order.shipment.trackingNumber
      ? { carrier: order.shipment.carrier, trackingNumber: order.shipment.trackingNumber, shippedAt: order.shipment.shippedAt }
      : null,
    deliveredAt: order.deliveredAt || null,
    timeline: (order.orderStatus || []).map((event) => ({ status: event.type, at: event.date })),
    address: order.addressSnapshot ? {
      name: order.addressSnapshot.name,
      line: [order.addressSnapshot.streetAddress, order.addressSnapshot.locality].filter(Boolean).join(", "),
      city: order.addressSnapshot.city,
      state: order.addressSnapshot.state,
      pinCode: order.addressSnapshot.pinCode,
      mobileNumber: order.addressSnapshot.mobileNumber,
    } : null,
    payment: {
      totalMrp: rupees(originalMinor),
      discount: rupees(originalMinor - paidMinor - couponMinor),
      couponCode: order.couponCode || null,
      couponDiscount: rupees(couponMinor),
      paid: rupees(paidMinor),
      method: describeMethod(order.paymentMethod),
      refunded: rupees(order.refundedMinor),
    },
    items: order.items.map((item) => {
      const product = productById.get(String(item.productId)) || {};
      const sizeEntry = sizeById.get(String(item.variantId));
      const image = sizeEntry?.variantId?.images?.[0];
      return {
        id: item._id,
        productId: item.productId,
        brand: item.brand || product.brand || "",
        name: item.description || product.name || product.description || "",
        image: item.image || (image ? image.url : null),
        size: item.selectedSize || null,
        color: item.color || null,
        quantity: item.purchasedQty,
        price: rupees(item.lineTotalMinor ?? Math.round(item.payablePrice * 100) * item.purchasedQty),
        returnableQuantity: Math.max(0, item.purchasedQty - (item.returnQty || 0)),
        status: itemStatus(item, order, refunds, returns),
      };
    }),
    refunds: refunds.map((refund) => refundView(refund, order)),
    returns: returns.map((ret) => ({
      id: ret._id,
      status: ret.status,
      requestedAt: ret.createdAt,
      items: ret.items.map((i) => ({ itemId: i.orderItemId, quantity: i.quantity, reason: i.reason })),
    })),
  };
};

// Headline for one card in "All orders": title, a sentence, and an icon kind.
const cardFor = (item, order, refunds, returns) => {
  const status = itemStatus(item, order, refunds, returns);
  const itemReturns = returns.filter((ret) => ret.items.some((i) => String(i.orderItemId) === String(item._id)));
  const refund = refunds.find((r) => r.reason === "cancellation" ||
    itemReturns.some((ret) => String(ret.refundId) === String(r._id)));
  const reasonText = refund && refund.reason === "cancellation" ? "the cancelled order" : "the return";
  const lines = {
    refunded: () => ({ title: "Refund Credited", kind: "refund",
      amount: rupees(refund.amountMinor), message: `for ${reasonText} has been processed successfully on` }),
    refund_pending: () => ({ title: "Refund Initiated", kind: "refund",
      amount: rupees(refund.amountMinor), message: `for ${reasonText} has been initiated on` }),
    return_requested: () => ({ title: "Return Requested", kind: "return", message: "Requested on" }),
    return_approved: () => ({ title: "Return Approved", kind: "return", message: "Pickup approved on" }),
    ordered: () => ({ title: "Order Placed", kind: "progress", message: "Placed on" }),
    packed: () => ({ title: "Packed", kind: "progress", message: "Packed on" }),
    shipped: () => ({ title: "Shipped", kind: "progress", message: "Shipped on" }),
    delivered: () => ({ title: "Delivered", kind: "done", message: "Delivered on" }),
    cancelled: () => ({ title: "Cancelled", kind: "cancelled", message: "Cancelled on" }),
  };
  const view = (lines[status.code] || lines.ordered)();
  return { ...view, code: status.code, at: status.at, refundId: refund ? refund._id : null };
};

// One card per ordered item, newest order first, so a 3-item order shows 3 cards like Myntra.
const orderCards = async (orders) => {
  const ids = orders.map((o) => o._id);
  const [refunds, returns] = await Promise.all([
    Refund.find({ orderId: { $in: ids } }).sort({ createdAt: -1 }).lean(),
    ReturnRequest.find({ orderId: { $in: ids } }).sort({ createdAt: -1 }).lean(),
  ]);
  const sizeIds = orders.flatMap((order) => (order.items || []).map((item) => item.variantId).filter(Boolean));
  const sizeEntries = await ProductSize.find({ _id: { $in: sizeIds } }).populate("variantId").lean();
  const sizeById = new Map(sizeEntries.map((entry) => [String(entry._id), entry]));
  return orders.flatMap((order) => {
    const orderRefunds = refunds.filter((r) => String(r.orderId) === String(order._id));
    const orderReturns = returns.filter((r) => String(r.orderId) === String(order._id));
    return (order.items || []).map((item) => {
      const product = item.productId && typeof item.productId === "object" ? item.productId : null;
      const sizeEntry = sizeById.get(String(item.variantId));
      const image = sizeEntry?.variantId?.images?.[0];
      return {
        orderId: order._id,
        itemId: item._id,
        brand: item.brand || (product && product.brand) || "Item",
        name: item.description || (product && (product.name || product.description)) || "",
        size: item.selectedSize || null,
        quantity: item.purchasedQty || 1,
        image: item.image || (image ? image.url : null),
        status: cardFor(item, order, orderRefunds, orderReturns),
      };
    });
  });
};

module.exports = { orderView, describeMethod, itemStatus, orderCards };
