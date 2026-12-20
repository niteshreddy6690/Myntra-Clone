const Order = require("../models/Order");
const Refund = require("../models/Refund");
const ReturnRequest = require("../models/ReturnRequest");
const ProductSize = require("../models/ProductSize");
const User = require("../models/User");

const PAID = { paymentStatus: "completed" };
// Older orders store only rupees; newer ones store exact paise.
const paidMinorExpr = {
  $ifNull: ["$amountMinor", { $round: [{ $multiply: [{ $ifNull: ["$totalAmount", 0] }, 100] }, 0] }],
};
const LOW_STOCK = 3;

const monthStart = (date, offset = 0) => new Date(date.getFullYear(), date.getMonth() + offset, 1);
const monthKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;

const percentChange = (current, previous) =>
  previous ? Math.round(((current - previous) / previous) * 1000) / 10 : null;

const sumOrders = async (from, to) => {
  const [row] = await Order.aggregate([
    { $match: { ...PAID, createdAt: { $gte: from, $lt: to } } },
    { $group: { _id: null, revenueMinor: { $sum: paidMinorExpr }, orders: { $sum: 1 } } },
  ]);
  return { revenueMinor: row ? row.revenueMinor : 0, orders: row ? row.orders : 0 };
};

const sumRefunds = async (from, to) => {
  const [row] = await Refund.aggregate([
    { $match: { status: { $ne: "failed" }, createdAt: { $gte: from, $lt: to } } },
    { $group: { _id: null, amountMinor: { $sum: "$amountMinor" } } },
  ]);
  return row ? row.amountMinor : 0;
};

const latestStatus = (order) => order.fulfillmentStatus ||
  (order.orderStatus && order.orderStatus.length ? order.orderStatus[order.orderStatus.length - 1].type : "ordered");

// Everything on the admin home screen, computed from real orders, refunds, returns and users.
const dashboard = async (now = new Date()) => {
  const thisMonth = monthStart(now);
  const nextMonth = monthStart(now, 1);
  const lastMonth = monthStart(now, -1);
  const yearAgo = monthStart(now, -11);

  const [current, previous, refundsCurrent, refundsPrevious, monthlyOrders, monthlyUsers, byStatus,
    latestOrders, newUsers, openReturns, failedRefunds, toShip, lowStock, totalCustomers] = await Promise.all([
    sumOrders(thisMonth, nextMonth),
    sumOrders(lastMonth, thisMonth),
    sumRefunds(thisMonth, nextMonth),
    sumRefunds(lastMonth, thisMonth),
    Order.aggregate([
      { $match: { ...PAID, createdAt: { $gte: yearAgo } } },
      { $group: { _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } },
        revenueMinor: { $sum: paidMinorExpr }, orders: { $sum: 1 } } },
    ]),
    User.aggregate([
      { $match: { createdAt: { $gte: yearAgo } } },
      { $group: { _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } }, users: { $sum: 1 } } },
    ]),
    Order.aggregate([
      { $match: PAID },
      { $group: { _id: { $ifNull: ["$fulfillmentStatus", "ordered"] }, count: { $sum: 1 } } },
    ]),
    Order.find(PAID).sort({ createdAt: -1 }).limit(8)
      .select("user addressSnapshot.name amountMinor totalAmount fulfillmentStatus orderStatus items createdAt")
      .populate("user", "name phonenumber").lean(),
    User.find({}).sort({ createdAt: -1 }).limit(6).select("name phonenumber createdAt").lean(),
    ReturnRequest.countDocuments({ status: { $in: ["requested", "approved"] } }),
    Refund.countDocuments({ status: "failed" }),
    Order.countDocuments({ ...PAID, fulfillmentStatus: { $in: ["ordered", "packed"] } }),
    ProductSize.aggregate([
      { $match: { isActive: true } },
      { $project: { sku: 1, size: 1, productId: 1, variantId: 1, available: { $subtract: ["$onHand", "$reserved"] } } },
      { $match: { available: { $lte: LOW_STOCK } } },
      { $sort: { available: 1, sku: 1 } },
      { $limit: 8 },
      { $lookup: { from: "colorvariants", localField: "variantId", foreignField: "_id", as: "colorVariant" } },
      { $unwind: { path: "$colorVariant", preserveNullAndEmptyArrays: true } },
      { $project: { sku: 1, size: 1, productId: 1, available: 1, color: "$colorVariant.color" } },
    ]),
    User.countDocuments({}),
  ]);

  const months = new Map();
  for (let i = 0; i < 12; i += 1) {
    const date = monthStart(now, i - 11);
    months.set(monthKey(date), {
      month: date.toLocaleString("en-IN", { month: "short" }), year: date.getFullYear(),
      revenue: 0, orders: 0, newCustomers: 0,
    });
  }
  for (const row of monthlyOrders) {
    const entry = months.get(row._id);
    if (entry) Object.assign(entry, { revenue: row.revenueMinor / 100, orders: row.orders });
  }
  for (const row of monthlyUsers) {
    const entry = months.get(row._id);
    if (entry) entry.newCustomers = row.users;
  }

  return {
    generatedAt: now,
    revenue: { current: current.revenueMinor / 100, previous: previous.revenueMinor / 100,
      changePercent: percentChange(current.revenueMinor, previous.revenueMinor) },
    orders: { current: current.orders, previous: previous.orders,
      changePercent: percentChange(current.orders, previous.orders) },
    refunds: { current: refundsCurrent / 100, previous: refundsPrevious / 100,
      changePercent: percentChange(refundsCurrent, refundsPrevious) },
    customers: { total: totalCustomers },
    attention: { toShip, openReturns, failedRefunds, lowStock: lowStock.length },
    ordersByStatus: Object.fromEntries(byStatus.map((row) => [row._id, row.count])),
    monthly: [...months.values()],
    latestOrders: latestOrders.map((order) => ({
      id: order._id,
      // Older orders have no address snapshot, so fall back to the account's name or phone ending.
      customer: (order.addressSnapshot && order.addressSnapshot.name) || (order.user && order.user.name) ||
        (order.user && order.user.phonenumber ? `Phone ending ${String(order.user.phonenumber).slice(-4)}` : "Deleted account"),
      items: (order.items || []).reduce((sum, item) => sum + (item.purchasedQty || 0), 0),
      amount: (order.amountMinor !== undefined ? order.amountMinor : Math.round((order.totalAmount || 0) * 100)) / 100,
      status: latestStatus(order),
      createdAt: order.createdAt,
    })),
    newCustomers: newUsers.map((user) => ({
      id: user._id, name: user.name || null, joinedAt: user.createdAt,
      // Only the last 4 digits, enough to tell customers apart.
      phoneEnding: user.phonenumber ? String(user.phonenumber).slice(-4) : null,
    })),
    lowStock: lowStock.map((variant) => ({
      id: variant._id, productId: variant.productId, sku: variant.sku,
      size: variant.size, color: variant.color, available: variant.available,
    })),
  };
};

module.exports = { dashboard, percentChange, LOW_STOCK };
