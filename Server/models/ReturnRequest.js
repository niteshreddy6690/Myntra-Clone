const mongoose = require("mongoose");

const RETURN_REASONS = ["size_issue", "damaged", "wrong_item", "quality", "not_as_described", "changed_mind"];

const returnRequestSchema = new mongoose.Schema(
  {
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order", required: true, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    items: [
      {
        orderItemId: { type: mongoose.Schema.Types.ObjectId, required: true },
        quantity: { type: Number, required: true, min: 1 },
        reason: { type: String, enum: RETURN_REASONS, required: true },
        // Decided at inspection: only sellable items go back into stock.
        restocked: { type: Boolean },
      },
    ],
    comment: { type: String, maxlength: 500 },
    status: {
      type: String,
      enum: ["requested", "approved", "rejected", "received"],
      default: "requested",
      index: true,
    },
    adminNote: { type: String, maxlength: 500 },
    refundId: { type: mongoose.Schema.Types.ObjectId, ref: "Refund" },
    history: [
      {
        status: String,
        at: Date,
        actor: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
      },
    ],
  },
  { timestamps: true }
);

module.exports = mongoose.model("ReturnRequest", returnRequestSchema);
module.exports.RETURN_REASONS = RETURN_REASONS;
