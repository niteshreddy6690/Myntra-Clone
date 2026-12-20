const mongoose = require("mongoose");

const wholeNumber = {
  validator: Number.isInteger,
  message: "{PATH} must be a whole number",
};

const productSizeSchema = new mongoose.Schema(
  {
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Product",
      required: true,
      index: true,
    },
    variantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ProductVariant",
      required: true,
      index: true,
    },
    size: { type: String, required: true, trim: true, uppercase: true },
    sku: { type: String, required: true, trim: true, uppercase: true },
    barcode: { type: String, trim: true },
    fitDetails: { type: String, trim: true, maxlength: 500 },
    mrpMinor: { type: Number, required: true, min: 0, validate: wholeNumber },
    sellingPriceMinor: { type: Number, required: true, min: 0, validate: wholeNumber },
    onHand: { type: Number, default: 0, min: 0, validate: wholeNumber },
    reserved: { type: Number, default: 0, min: 0, validate: wholeNumber },
    isActive: { type: Boolean, default: true },
    salesPaused: { type: Boolean, default: false },
  },
  { timestamps: true }
);

productSizeSchema.pre("validate", function (next) {
  if (this.sellingPriceMinor > this.mrpMinor) {
    this.invalidate("sellingPriceMinor", "Selling price cannot exceed MRP");
  }
  next();
});

productSizeSchema.index({ sku: 1 }, { unique: true });
productSizeSchema.index({ variantId: 1, size: 1 }, { unique: true });
productSizeSchema.index({ barcode: 1 }, { unique: true, sparse: true });

module.exports = mongoose.model("ProductSize", productSizeSchema);
