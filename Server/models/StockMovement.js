const mongoose = require("mongoose");

// Append-only audit trail of on-hand stock changes.
const stockMovementSchema = new mongoose.Schema(
  {
    variantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ProductVariant",
      required: true,
      index: true,
    },
    delta: { type: Number, required: true },
    onHandBefore: { type: Number, required: true },
    onHandAfter: { type: Number, required: true },
    reason: {
      type: String,
      enum: ["initial", "restock", "correction", "damage", "return", "sale", "cancellation"],
      required: true,
    },
    note: { type: String, maxlength: 300 },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order" },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

// One sale movement per order line keeps commit retries from double counting.
stockMovementSchema.index(
  { orderId: 1, variantId: 1, reason: 1 },
  { unique: true, partialFilterExpression: { reason: "sale" } }
);

module.exports = mongoose.model("StockMovement", stockMovementSchema);
