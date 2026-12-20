const mongoose = require("mongoose");

// A color-level option. Purchasable size and stock data lives in ProductSize.
const variantSchema = new mongoose.Schema(
  {
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Product",
      required: true,
    },
    color: { type: String, required: true, trim: true, lowercase: true },
    images: {
      type: [{
        url: { type: String, required: true },
        name: { type: String },
        blurHashUrl: { type: String },
      }],
      default: [],
    },
    isActive: { type: Boolean, default: true },
    salesPaused: { type: Boolean, default: false },
  },
  { timestamps: true }
);

variantSchema.index({ productId: 1, color: 1 }, { unique: true });

module.exports = mongoose.model("ProductVariant", variantSchema, "colorvariants");
