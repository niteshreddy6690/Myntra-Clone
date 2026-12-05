const mongoose = require("mongoose");

const wholeNumber = { validator: Number.isInteger, message: "{PATH} must be a whole number" };

// Shared discount terms for automatic promotions and coupons. Amounts are integer paise.
const discountFields = () => ({
  discountType: { type: String, enum: ["percentage", "fixed"], required: true },
  // Percent (1-100) for percentage discounts, paise for fixed discounts.
  value: { type: Number, required: true, min: 1, validate: wholeNumber },
  maxDiscountMinor: { type: Number, min: 1, validate: wholeNumber },
  startsAt: { type: Date, required: true },
  // Exclusive: the discount stops applying at this instant.
  endsAt: { type: Date, required: true },
  status: { type: String, enum: ["active", "disabled"], default: "active" },
  // Empty scopes mean every product.
  productIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "Product" }],
  categoryIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "Category" }],
});

const validateTerms = function (next) {
  if (this.endsAt && this.startsAt && this.endsAt <= this.startsAt) {
    this.invalidate("endsAt", "End time must be after the start time");
  }
  if (this.discountType === "percentage" && this.value > 100) {
    this.invalidate("value", "Percentage discounts cannot exceed 100");
  }
  next();
};

module.exports = { discountFields, validateTerms, wholeNumber };
