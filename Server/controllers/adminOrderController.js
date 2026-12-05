const mongoose = require("mongoose");
const Order = require("../models/Order");
const Refund = require("../models/Refund");
const ReturnRequest = require("../models/ReturnRequest");
const catchAsync = require("../utils/catchAsync");
const ApiError = require("../utils/ApiError");
const fulfillment = require("../services/fulfillmentServices");
const refunds = require("../services/refundServices");
const dashboardService = require("../services/dashboardServices");

const dashboard = catchAsync(async (req, res) => {
  res.status(200).json(await dashboardService.dashboard());
});

const page = (req) => {
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 100);
  const skip = Math.max(parseInt(req.query.page, 10) - 1 || 0, 0) * limit;
  return { limit, skip };
};

const statusFilter = (value, allowed) => {
  if (value === undefined) return {};
  if (!allowed.includes(value)) throw new ApiError(400, `status must be one of: ${allowed.join(", ")}`);
  return { status: value };
};

const listOrders = catchAsync(async (req, res) => {
  const { limit, skip } = page(req);
  const statuses = Object.keys(fulfillment.TRANSITIONS);
  const filter = { paymentStatus: "completed" };
  if (req.query.user !== undefined) {
    if (!mongoose.isValidObjectId(req.query.user)) throw new ApiError(400, "Invalid customer");
    filter.user = req.query.user;
  }
  if (req.query.id !== undefined) {
    if (!mongoose.isValidObjectId(req.query.id)) throw new ApiError(400, "Order id must be 24 characters (0-9, a-f)");
    filter._id = req.query.id;
  }
  if (req.query.status !== undefined) {
    if (!statuses.includes(req.query.status)) {
      throw new ApiError(400, `status must be one of: ${statuses.join(", ")}`);
    }
    filter.fulfillmentStatus = req.query.status;
  }
  const [orders, total] = await Promise.all([
    Order.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit)
      .select("user items totalAmount amountMinor fulfillmentStatus orderStatus shipment deliveredAt " +
        "couponCode refundedMinor addressSnapshot paymentMethod createdAt"),
    Order.countDocuments(filter),
  ]);
  res.set("X-Total-Count", String(total));
  res.status(200).json(orders);
});

const updateOrderStatus = catchAsync(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new ApiError(400, "Invalid order");
  const { status, carrier, trackingNumber, note } = req.body || {};
  const { order, refund } = await fulfillment.updateStatus(req.params.id, {
    status, carrier, trackingNumber, note, actor: req.user.id,
  });
  res.status(200).json({ order, refund });
});

const listReturns = catchAsync(async (req, res) => {
  const { limit, skip } = page(req);
  const returns = await ReturnRequest.find(statusFilter(req.query.status,
    ["requested", "approved", "rejected", "received"])).sort({ createdAt: -1 }).skip(skip).limit(limit);
  res.status(200).json(returns);
});

const reviewReturn = catchAsync(async (req, res) => {
  const { action, adminNote, restock } = req.body || {};
  const result = await fulfillment.reviewReturn(req.params.id, {
    action, adminNote, restock, actor: req.user.id,
  });
  res.status(200).json(result);
});

const listRefunds = catchAsync(async (req, res) => {
  const { limit, skip } = page(req);
  const refundList = await Refund.find(statusFilter(req.query.status,
    ["requested", "pending", "processed", "failed", "manual"])).sort({ createdAt: -1 }).skip(skip).limit(limit);
  res.status(200).json(refundList);
});

const retryRefund = catchAsync(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new ApiError(400, "Invalid refund");
  res.status(200).json(await refunds.retryFailedRefund(req.params.id));
});

module.exports = { dashboard, listOrders, updateOrderStatus, listReturns, reviewReturn, listRefunds, retryRefund };
