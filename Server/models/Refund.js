const mongoose = require("mongoose");

// One refund of money to the customer, tracked until the provider confirms it.
const refundSchema = new mongoose.Schema(
  {
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order", required: true, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    returnId: { type: mongoose.Schema.Types.ObjectId, ref: "ReturnRequest" },
    reason: { type: String, enum: ["cancellation", "return"], required: true },
    paymentId: { type: String },
    amountMinor: { type: Number, required: true, min: 1 },
    // requested: not yet accepted by the provider; manual: no online payment to refund.
    status: {
      type: String,
      enum: ["requested", "pending", "processed", "failed", "manual"],
      default: "requested",
      index: true,
    },
    // Each attempt uses its own idempotency key; retries of one attempt reuse it.
    attempt: { type: Number, default: 0 },
    providerRefundId: { type: String },
    lastError: { type: String },
    lastCheckedAt: { type: Date },
    // Lease held by whichever process is talking to the provider about this refund.
    lockedUntil: { type: Date },
    lockToken: { type: String },
    processedAt: { type: Date },
    // Bank reference (ARN/RRN) customers can quote to their bank.
    bankReference: { type: String },
  },
  { timestamps: true }
);

refundSchema.index(
  { orderId: 1, reason: 1 },
  { unique: true, partialFilterExpression: { reason: "cancellation" } }
);
refundSchema.index({ returnId: 1 }, { unique: true, partialFilterExpression: { returnId: { $type: "objectId" } } });

module.exports = mongoose.model("Refund", refundSchema);
