const crypto = require("crypto");
const Refund = require("../models/Refund");
const ApiError = require("../utils/ApiError");
const { getGateway, createIdempotentRefund } = require("./paymentGateway");

const MAX_ATTEMPTS = 3;

const paidMinor = (order) =>
  order.amountMinor !== undefined && order.amountMinor !== null
    ? order.amountMinor
    : Math.round((order.totalAmount || 0) * 100);

// Inside a transaction: reserves the amount against the order and creates the record.
// The caller must save the order in the same transaction.
const recordRefund = async (order, { amountMinor, reason, returnId }, session) => {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    throw new ApiError(400, "Refund amount must be positive");
  }
  if ((order.refundedMinor || 0) + amountMinor > paidMinor(order)) {
    throw new ApiError(409, "Refund would exceed the amount paid");
  }
  order.refundedMinor = (order.refundedMinor || 0) + amountMinor;
  const [refund] = await Refund.create([{
    orderId: order._id,
    user: order.user,
    returnId,
    reason,
    amountMinor,
    paymentId: order.paymentId,
    // Orders placed before verified payments have no payment id to refund against.
    status: order.paymentId ? "requested" : "manual",
  }], { session });
  return refund;
};

const describe = (err) =>
  String((err && err.error && err.error.description) || (err && err.name) || "Refund failed").slice(0, 200);

const LEASE_MS = 2 * 60 * 1000;

// Works out the next state from the provider. Pure apart from provider calls.
const advance = async (refund, gateway) => {
  const next = { status: refund.status, attempt: refund.attempt, providerRefundId: refund.providerRefundId };
  const referenceOf = (entity) => entity && entity.acquirer_data &&
    (entity.acquirer_data.arn || entity.acquirer_data.rrn || entity.acquirer_data.utr);
  if (next.providerRefundId) {
    const remote = await gateway.payments.fetchRefund(refund.paymentId, next.providerRefundId);
    if (remote.status === "processed") {
      next.status = "processed";
      next.bankReference = referenceOf(remote);
    } else if (remote.status === "failed") {
      if (next.attempt + 1 >= MAX_ATTEMPTS) {
        next.status = "failed";
        next.lastError = "Provider rejected the refund after several attempts";
        console.error("Refund needs manual attention", String(refund._id));
      } else {
        next.attempt += 1;
        next.providerRefundId = undefined;
        next.status = "requested";
      }
    }
  }
  if (!next.providerRefundId && next.status === "requested") {
    const created = await createIdempotentRefund(gateway, refund.paymentId, {
      amount: refund.amountMinor,
      speed: "normal",
      notes: { order_id: String(refund.orderId), reason: refund.reason },
    }, `rf_${refund._id}_${next.attempt}`);
    next.providerRefundId = created.id;
    next.status = created.status === "processed" ? "processed" : "pending";
    next.bankReference = referenceOf(created);
  }
  return next;
};

// Sends or re-checks one refund. Only the holder of a short lease may act, and its
// result is saved only if it still holds the lease, so concurrent workers cannot
// overwrite each other or start a second refund.
const submitRefund = async (refundId, gateway = getGateway(), now = new Date()) => {
  const token = crypto.randomUUID();
  const refund = await Refund.findOneAndUpdate(
    {
      _id: refundId,
      status: { $in: ["requested", "pending"] },
      $or: [{ lockedUntil: { $exists: false } }, { lockedUntil: null }, { lockedUntil: { $lte: now } }],
    },
    { $set: { lockedUntil: new Date(now.getTime() + LEASE_MS), lockToken: token } },
    { new: true }
  );
  if (!refund) return Refund.findById(refundId);

  let next;
  let lastError;
  try {
    next = await advance(refund, gateway);
  } catch (err) {
    next = { status: refund.status, attempt: refund.attempt, providerRefundId: refund.providerRefundId };
    lastError = describe(err);
    console.error("Refund submission failed:", lastError, String(refund._id));
  }
  const set = { status: next.status, attempt: next.attempt, lastCheckedAt: new Date() };
  const unset = { lockedUntil: "", lockToken: "" };
  if (next.providerRefundId) set.providerRefundId = next.providerRefundId; else unset.providerRefundId = "";
  const error = lastError || next.lastError;
  if (error) set.lastError = error; else unset.lastError = "";
  if (next.status === "processed") set.processedAt = new Date();
  if (next.bankReference) set.bankReference = String(next.bankReference).slice(0, 40);
  const saved = await Refund.findOneAndUpdate(
    { _id: refund._id, lockToken: token },
    { $set: set, $unset: unset },
    { new: true }
  );
  if (!saved) {
    console.error("Refund lease expired before saving; result discarded", String(refund._id));
    return Refund.findById(refund._id);
  }
  return saved;
};

// Retries unsent refunds and polls pending ones until the provider confirms them.
const runRefundSweep = async (gateway = getGateway(), now = new Date(), limit = 50) => {
  const recheckBefore = new Date(now.getTime() - 10 * 60 * 1000);
  const due = await Refund.find({
    status: { $in: ["requested", "pending"] },
    $or: [{ lastCheckedAt: { $exists: false } }, { lastCheckedAt: { $lte: recheckBefore } }],
  }).sort({ lastCheckedAt: 1, createdAt: 1 }).limit(limit);
  const summary = { checked: 0, processed: 0, failed: 0 };
  for (const refund of due) {
    const result = await submitRefund(refund._id, gateway);
    summary.checked += 1;
    if (result && result.status === "processed") summary.processed += 1;
    if (result && result.status === "failed") summary.failed += 1;
  }
  return summary;
};

// Admin action after fixing the cause of a failed refund.
const retryFailedRefund = async (refundId, gateway = getGateway()) => {
  const refund = await Refund.findOneAndUpdate(
    { _id: refundId, status: "failed" },
    { $set: { status: "requested" }, $inc: { attempt: 1 },
      $unset: { providerRefundId: "", lockedUntil: "", lockToken: "" } },
    { new: true }
  );
  if (!refund) throw new ApiError(409, "Only failed refunds can be retried");
  return submitRefund(refund._id, gateway);
};

module.exports = { paidMinor, recordRefund, submitRefund, runRefundSweep, retryFailedRefund, MAX_ATTEMPTS };
