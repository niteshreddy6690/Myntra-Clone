const mongoose = require("mongoose");
const Order = require("../models/Order");
const Refund = require("../models/Refund");
const ReturnRequest = require("../models/ReturnRequest");
const catchAsync = require("../utils/catchAsync");
const ApiError = require("../utils/ApiError");
const fulfillment = require("../services/fulfillmentServices");

// Customer-facing allowlists: no admin notes, actors, payment ids or checkout bookkeeping.
const REFUND_FIELDS = "amountMinor status reason returnId createdAt processedAt";
const ORDER_FIELDS = "items totalAmount amountMinor originalTotal promotionDiscountMinor couponCode " +
  "couponDiscountMinor paymentStatus orderStatus fulfillmentStatus shipment deliveredAt orderCancelledAt " +
  "addressSnapshot refundedMinor createdAt";
const RETURN_FIELDS = "items comment status refundId createdAt updatedAt";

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

const ownedOrderId = (req) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new ApiError(400, "Invalid order");
  return req.params.id;
};

const getOrder = catchAsync(async (req, res) => {
  const id = ownedOrderId(req);
  const order = await Order.findOne({ _id: id, user: req.user.id, paymentStatus: { $ne: "pending" } })
    .select(ORDER_FIELDS);
  if (!order) throw new ApiError(404, "Order not found");
  const [returns, refunds] = await Promise.all([
    ReturnRequest.find({ orderId: id, user: req.user.id }).select(RETURN_FIELDS).sort({ createdAt: -1 }),
    Refund.find({ orderId: id, user: req.user.id }).select(REFUND_FIELDS).sort({ createdAt: -1 }),
  ]);
  res.status(200).json({ order, status: fulfillment.currentStatus(order), returns, refunds });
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

module.exports = { createOrder, getOrders, getOrder, cancelOrder, requestReturn };
