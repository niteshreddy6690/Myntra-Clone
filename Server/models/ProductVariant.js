const mongoose = require("mongoose");

const wholeNumber = {
  validator: Number.isInteger,
  message: "{PATH} must be a whole number",
};

// A purchasable color/size combination of a Product. Prices are integer paise.
const variantSchema = new mongoose.Schema(
  {
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Product",
      required: true,
    },
    sku: { type: String, required: true, trim: true, uppercase: true },
    color: { type: String, trim: true, lowercase: true, default: "" },
    size: { type: String, required: true, trim: true, uppercase: true },
    mrpMinor: { type: Number, required: true, min: 0, validate: wholeNumber },
    sellingPriceMinor: { type: Number, required: true, min: 0, validate: wholeNumber },
    onHand: { type: Number, default: 0, min: 0, validate: wholeNumber },
    reserved: { type: Number, default: 0, min: 0, validate: wholeNumber },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

variantSchema.pre("validate", function (next) {
  if (this.sellingPriceMinor > this.mrpMinor) {
    this.invalidate("sellingPriceMinor", "Selling price cannot exceed MRP");
  }
  next();
});

variantSchema.index({ sku: 1 }, { unique: true });
variantSchema.index({ productId: 1, color: 1, size: 1 }, { unique: true });

module.exports = mongoose.model("ProductVariant", variantSchema);
