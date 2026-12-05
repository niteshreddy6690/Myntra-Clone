const Razorpay = require("razorpay");
const ApiError = require("../utils/ApiError");

const getGateway = () => {
  if (!process.env.KEY_ID || !process.env.KEY_SECRET) {
    throw new ApiError(503, "Payment service is not configured");
  }
  return new Razorpay({
    key_id: process.env.KEY_ID,
    key_secret: process.env.KEY_SECRET,
  });
};

// Razorpay replays the original result when the same key and body are retried.
const createIdempotentRefund = (gateway, paymentId, body, idempotencyKey) => {
  if (typeof gateway.createRefund === "function") {
    return gateway.createRefund(paymentId, body, idempotencyKey);
  }
  const client = new Razorpay({
    key_id: process.env.KEY_ID,
    key_secret: process.env.KEY_SECRET,
    headers: { "X-Refund-Idempotency": idempotencyKey },
  });
  return client.payments.refund(paymentId, body);
};

module.exports = { getGateway, createIdempotentRefund };
