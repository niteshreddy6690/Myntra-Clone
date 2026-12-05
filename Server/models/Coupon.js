const mongoose = require("mongoose");
const { discountFields, validateTerms, wholeNumber } = require("./discountTerms");

// Customer-entered cart discount.
const couponSchema = new mongoose.Schema(
  {
    code: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      match: [/^[A-Z0-9]{3,20}$/, "Code must be 3-20 letters or digits"],
    },
    description: { type: String, trim: true, maxlength: 200 },
    market: { type: String, enum: ["IN"], default: "IN" },
    ...discountFields(),
    minSubtotalMinor: { type: Number, default: 0, min: 0, validate: wholeNumber },
    // When true, items already discounted by a promotion do not count toward the coupon.
    excludePromotedItems: { type: Boolean, default: false },
    // Total uses across all customers; unset means unlimited.
    usageLimit: { type: Number, min: 1, validate: wholeNumber },
    perUserLimit: { type: Number, default: 1, required: true, min: 1, validate: wholeNumber },
    // Uses held by pending checkouts plus completed orders. Changed only atomically.
    usedCount: { type: Number, default: 0, min: 0, validate: wholeNumber },
  },
  { timestamps: true }
);

couponSchema.pre("validate", validateTerms);
couponSchema.index({ code: 1 }, { unique: true });

module.exports = mongoose.model("Coupon", couponSchema);
