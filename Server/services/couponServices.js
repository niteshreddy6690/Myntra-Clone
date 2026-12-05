const mongoose = require("mongoose");
const Coupon = require("../models/Coupon");
const CouponUsage = require("../models/CouponUsage");
const ApiError = require("../utils/ApiError");

const CODE_PATTERN = /^[A-Z0-9]{3,20}$/;

const normalizeCode = (code) => {
  const normalized = typeof code === "string" ? code.trim().toUpperCase() : "";
  if (!CODE_PATTERN.test(normalized)) throw new ApiError(400, "Enter a valid coupon code");
  return normalized;
};

// Holds one use of the coupon for a pending checkout. Runs inside the checkout transaction.
const claimCoupon = async (couponId, userId, now, session) => {
  const coupon = await Coupon.findOneAndUpdate(
    {
      _id: couponId,
      status: "active",
      startsAt: { $lte: now },
      endsAt: { $gt: now },
      $or: [
        { usageLimit: { $exists: false } },
        { usageLimit: null },
        { $expr: { $lt: ["$usedCount", "$usageLimit"] } },
      ],
    },
    { $inc: { usedCount: 1 } },
    { new: true, session }
  );
  if (!coupon) throw new ApiError(409, "This coupon is no longer available. Remove it to continue");
  try {
    // At the limit the filter misses, the upsert collides with the unique index, and we refuse.
    await CouponUsage.findOneAndUpdate(
      { couponId, userId, count: { $lt: coupon.perUserLimit || 1 } },
      { $inc: { count: 1 } },
      { upsert: true, new: true, session }
    );
  } catch (err) {
    if (err.code === 11000) throw new ApiError(409, "You have already used this coupon. Remove it to continue");
    throw err;
  }
};

// Returns a held use when a checkout is cancelled. With includeRedeemed, also returns the
// use of a paid order that is cancelled. Mutates the order; caller saves it.
const releaseCoupon = async (order, session, { includeRedeemed = false } = {}) => {
  const releasable = includeRedeemed ? ["claimed", "redeemed"] : ["claimed"];
  if (!order.couponId || !releasable.includes(order.couponStatus)) return;
  await Coupon.updateOne(
    { _id: order.couponId, usedCount: { $gt: 0 } },
    { $inc: { usedCount: -1 } },
    { session }
  );
  await CouponUsage.updateOne(
    { couponId: order.couponId, userId: order.user, count: { $gt: 0 } },
    { $inc: { count: -1 } },
    { session }
  );
  order.couponStatus = "released";
};

const usageCount = async (couponId, userId) => {
  if (!userId || !mongoose.isValidObjectId(userId)) return 0;
  const usage = await CouponUsage.findOne({ couponId, userId });
  return usage ? usage.count : 0;
};

module.exports = { normalizeCode, claimCoupon, releaseCoupon, usageCount, CODE_PATTERN };
