const { test, afterEach } = require("node:test");
const Promotion = require("../models/Promotion");
// Unit tests run without a database: no promotions are live unless a test says so.
require("node:test").mock.method(Promotion, "find", async () => []);
const assert = require("node:assert/strict");
const crypto = require("crypto");
const mongoose = require("mongoose");
const Cart = require("../models/Cart");
const Order = require("../models/Order");
const Address = require("../models/Address");
const checkout = require("../services/checkoutServices");

const userId = "507f1f77bcf86cd799439011";
const addressId = "507f1f77bcf86cd799439012";
const cartId = "507f1f77bcf86cd799439013";
const paymentId = "pay_late123";
const providerOrderId = "order_test123";
const originalKey = process.env.KEY_SECRET;
const originalWebhookKey = process.env.RAZORPAY_WEBHOOK_SECRET;
const now = new Date("2026-12-05T10:00:00Z");
const minutesAgo = (n) => new Date(now.getTime() - n * 60000);

afterEach(() => {
  if (originalKey === undefined) delete process.env.KEY_SECRET;
  else process.env.KEY_SECRET = originalKey;
  if (originalWebhookKey === undefined) delete process.env.RAZORPAY_WEBHOOK_SECRET;
  else process.env.RAZORPAY_WEBHOOK_SECRET = originalWebhookKey;
});

const makeOrder = (overrides = {}) => {
  const order = {
    _id: "507f1f77bcf86cd799439015",
    user: userId,
    checkoutCartId: cartId,
    addressId,
    razorpayOrderId: providerOrderId,
    checkoutExpiresAt: minutesAgo(1),
    createdAt: minutesAgo(31),
    amountMinor: 160000,
    totalAmount: 1600,
    originalTotal: 2000,
    currency: "INR",
    paymentStatus: "pending",
    ...overrides,
  };
  order.save = async () => order;
  return order;
};

const payment = (overrides = {}) => ({
  id: paymentId,
  order_id: providerOrderId,
  amount: 160000,
  currency: "INR",
  status: "captured",
  captured: true,
  amount_refunded: 0,
  ...overrides,
});

const mockSession = (t) => {
  const session = {
    withTransaction: t.mock.fn(async (fn) => fn()),
    endSession: t.mock.fn(async () => {}),
  };
  t.mock.method(mongoose, "startSession", async () => session);
  return session;
};

test("an expired unpaid checkout is cancelled and its cart is unlocked", async (t) => {
  const session = mockSession(t);
  const order = makeOrder();
  t.mock.method(Order, "findOne", () => ({ session: async () => order }));
  const unlock = t.mock.method(Cart, "findOneAndUpdate", async (filter, update, options) => {
    assert.equal(filter._id, cartId);
    assert.equal(filter.user, userId);
    assert.equal(filter.status, "checkout");
    assert.equal(update.$set.status, "active");
    assert.equal(options.session, session);
    return {};
  });
  const result = await checkout.reconcileOrder(order, {
    orders: { fetchPayments: async () => ({ items: [payment({ status: "failed", captured: false })] }) },
  }, now);
  assert.equal(result.status, "cancelled");
  assert.equal(order.paymentStatus, "cancelled");
  assert.equal(order.checkoutCartId, undefined);
  assert.equal(order.cancelledCheckoutCartId, cartId);
  assert.equal(order.cancelReason, "expired_unpaid");
  assert.equal(unlock.mock.callCount(), 1);
});

test("a payment captured after the deadline still completes the order", async (t) => {
  mockSession(t);
  const order = makeOrder();
  t.mock.method(Order, "findOne", () => ({ session: async () => order }));
  t.mock.method(Cart, "findOneAndUpdate", async (filter, update) => {
    assert.equal(update.$set.status, "ordered");
    return {};
  });
  const result = await checkout.reconcileOrder(order, {
    orders: { fetchPayments: async () => ({ items: [payment()] }) },
    payments: { fetch: async () => payment() },
  }, now);
  assert.equal(result.status, "completed");
  assert.equal(order.paymentStatus, "completed");
});

test("an authorized payment is given a grace period before the checkout is cancelled", async (t) => {
  const startSession = t.mock.method(mongoose, "startSession", async () => {
    throw new Error("Must not cancel while a payment is processing");
  });
  const order = makeOrder();
  const authorized = payment({ status: "authorized", captured: false });
  const gateway = { orders: { fetchPayments: async () => ({ items: [authorized] }) } };
  assert.equal((await checkout.reconcileOrder(order, gateway, now)).status, "processing");
  assert.equal(startSession.mock.callCount(), 0);

  // Beyond the grace period the checkout is released instead of holding the cart forever.
  mockSession(t);
  t.mock.method(Order, "findOne", () => ({ session: async () => order }));
  t.mock.method(Cart, "findOneAndUpdate", async () => ({}));
  const later = new Date(now.getTime() + 3 * 60 * 60 * 1000);
  assert.equal((await checkout.reconcileOrder(order, gateway, later)).status, "cancelled");
});

test("a checkout that has not expired stays pending", async (t) => {
  const order = makeOrder({ checkoutExpiresAt: new Date(now.getTime() + 60000) });
  const result = await checkout.reconcileOrder(order, {
    orders: { fetchPayments: async () => ({ items: [] }) },
  }, now);
  assert.equal(result.status, "pending");
});

test("legacy pending orders without an expiry use creation time", async (t) => {
  mockSession(t);
  const order = makeOrder({ checkoutExpiresAt: undefined, createdAt: minutesAgo(45) });
  t.mock.method(Order, "findOne", () => ({ session: async () => order }));
  t.mock.method(Cart, "findOneAndUpdate", async () => ({}));
  const result = await checkout.reconcileOrder(order, {
    orders: { fetchPayments: async () => ({ items: [] }) },
  }, now);
  assert.equal(result.status, "cancelled");
});


const refundGateway = (t, { refunds = [], created = { id: "rfnd_1", status: "processed" } } = {}) => {
  const createRefund = t.mock.fn(async () => created);
  return {
    createRefund,
    payments: {
      fetch: async () => payment(),
      fetchMultipleRefund: async () => ({ items: refunds }),
    },
  };
};

test("a late captured payment is refunded once, idempotently, for the full amount", async (t) => {
  const order = makeOrder({ paymentStatus: "cancelled", checkoutCartId: undefined });
  const updates = [];
  t.mock.method(Order, "findOneAndUpdate", async (filter, update) => {
    updates.push({ filter, update });
    return order;
  });
  const gateway = refundGateway(t);
  await checkout.refundLatePayment(order, payment(), gateway);
  assert.equal(gateway.createRefund.mock.callCount(), 1);
  const [id, body, key] = gateway.createRefund.mock.calls[0].arguments;
  assert.equal(id, paymentId);
  assert.equal(body.amount, 160000);
  assert.equal(body.receipt, `chk_${order._id}`);
  assert.equal(key, `late_${order._id}_0`);
  assert.ok(key.length >= 10);
  assert.equal(updates[0].filter.paymentStatus, "cancelled");
  assert.equal(updates[0].update.$set.refundPaymentId, paymentId);
  assert.equal(updates[1].update.$set.refundId, "rfnd_1");
  assert.equal(updates[1].update.$set.refundStatus, "processed");
});

test("a pending provider refund is not duplicated and stays tracked as pending", async (t) => {
  const order = makeOrder({ paymentStatus: "cancelled" });
  const updates = [];
  t.mock.method(Order, "findOneAndUpdate", async (filter, update) => {
    updates.push(update);
    return order;
  });
  const gateway = refundGateway(t, {
    refunds: [{ id: "rfnd_pending", amount: 160000, status: "pending" }],
  });
  await checkout.refundLatePayment(order, payment(), gateway);
  assert.equal(gateway.createRefund.mock.callCount(), 0);
  assert.equal(updates[1].$set.refundStatus, "pending");
  assert.equal(updates[1].$set.refundId, "rfnd_pending");
});

test("a partial refund is topped up with only the outstanding amount", async (t) => {
  const order = makeOrder({ paymentStatus: "cancelled" });
  t.mock.method(Order, "findOneAndUpdate", async () => order);
  const gateway = refundGateway(t, {
    refunds: [{ id: "rfnd_part", amount: 50000, status: "processed" }],
  });
  await checkout.refundLatePayment(order, payment(), gateway);
  assert.equal(gateway.createRefund.mock.calls[0].arguments[1].amount, 110000);
});

test("a failed refund is retried with a new idempotency key", async (t) => {
  const order = makeOrder({ paymentStatus: "cancelled" });
  t.mock.method(Order, "findOneAndUpdate", async () => order);
  const gateway = refundGateway(t, {
    refunds: [{ id: "rfnd_failed", amount: 160000, status: "failed" }],
  });
  await checkout.refundLatePayment(order, payment(), gateway);
  const [, body, key] = gateway.createRefund.mock.calls[0].arguments;
  assert.equal(body.amount, 160000);
  assert.equal(key, `late_${order._id}_1`);
});

test("an order whose refund is already processed makes no provider calls", async (t) => {
  const done = makeOrder({ paymentStatus: "cancelled", refundStatus: "processed" });
  t.mock.method(Order, "findOneAndUpdate", async () => done);
  const gateway = refundGateway(t);
  gateway.payments.fetchMultipleRefund = t.mock.fn();
  await checkout.refundLatePayment(done, payment({ status: "refunded" }), gateway);
  assert.equal(gateway.payments.fetchMultipleRefund.mock.callCount(), 0);
  assert.equal(gateway.createRefund.mock.callCount(), 0);
});

test("refunds are refused for mismatched payments or already-claimed orders", async (t) => {
  const order = makeOrder({ paymentStatus: "cancelled" });
  const update = t.mock.method(Order, "findOneAndUpdate", async () => null);
  const gateway = refundGateway(t);
  for (const mismatch of [{ amount: 1 }, { currency: "USD" }, { order_id: "order_other" },
    { status: "authorized" }]) {
    await assert.rejects(checkout.refundLatePayment(order, payment(mismatch), gateway),
      { statusCode: 409 });
  }
  assert.equal(update.mock.callCount(), 0);
  await assert.rejects(checkout.refundLatePayment(order, payment(), gateway), { statusCode: 409 });
  assert.equal(gateway.createRefund.mock.callCount(), 0);
});


test("a browser callback arriving after cancellation triggers a refund, not an order", async (t) => {
  process.env.KEY_SECRET = "test-only-secret";
  mockSession(t);
  const order = makeOrder({ paymentStatus: "cancelled", checkoutCartId: undefined });
  t.mock.method(Order, "findOne", (filter) => filter.razorpayOrderId
    ? Promise.resolve(order) : { session: async () => order });
  t.mock.method(Order, "findOneAndUpdate", async () => order);
  const gateway = refundGateway(t);
  const signature = crypto.createHmac("sha256", process.env.KEY_SECRET)
    .update(`${providerOrderId}|${paymentId}`).digest("hex");
  await assert.rejects(checkout.verifyCheckout(userId, {
    razorpay_order_id: providerOrderId,
    razorpay_payment_id: paymentId,
    razorpay_signature: signature,
  }, gateway), { statusCode: 409, message: /refunded/ });
  assert.equal(gateway.createRefund.mock.callCount(), 1);
  assert.equal(order.paymentStatus, "cancelled");
});

test("a callback that loses the race to cancellation is refunded via the transaction check", async (t) => {
  process.env.KEY_SECRET = "test-only-secret";
  mockSession(t);
  const stale = makeOrder();
  const current = makeOrder({ paymentStatus: "cancelled", checkoutCartId: undefined });
  t.mock.method(Order, "findOne", (filter) => filter.razorpayOrderId
    ? Promise.resolve(stale) : { session: async () => current });
  t.mock.method(Order, "findOneAndUpdate", async () => current);
  const gateway = refundGateway(t);
  const signature = crypto.createHmac("sha256", process.env.KEY_SECRET)
    .update(`${providerOrderId}|${paymentId}`).digest("hex");
  await assert.rejects(checkout.verifyCheckout(userId, {
    razorpay_order_id: providerOrderId,
    razorpay_payment_id: paymentId,
    razorpay_signature: signature,
  }, gateway), { statusCode: 409, message: /refunded/ });
  assert.equal(gateway.createRefund.mock.callCount(), 1);
});


const signedWebhook = (entity) => {
  process.env.RAZORPAY_WEBHOOK_SECRET = "test-webhook-secret";
  const raw = Buffer.from(JSON.stringify({
    event: "payment.captured",
    payload: { payment: { entity } },
  }));
  const signature = crypto.createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET)
    .update(raw).digest("hex");
  return { raw, signature };
};

test("a captured webhook for a cancelled checkout is acknowledged after refunding", async (t) => {
  mockSession(t);
  const order = makeOrder({ paymentStatus: "cancelled", checkoutCartId: undefined });
  t.mock.method(Order, "findOne", (filter) => filter.razorpayOrderId
    ? Promise.resolve(order) : { session: async () => order });
  t.mock.method(Order, "findOneAndUpdate", async () => order);
  const gateway = refundGateway(t);
  const { raw, signature } = signedWebhook(payment());
  await checkout.handleWebhook(raw, signature, gateway);
  assert.equal(gateway.createRefund.mock.callCount(), 1);
});

test("a repeated webhook for an already refunded payment is acknowledged without side effects", async (t) => {
  const order = makeOrder({
    paymentStatus: "cancelled", checkoutCartId: undefined, refundStatus: "processed",
  });
  t.mock.method(Order, "findOne", async () => order);
  t.mock.method(Order, "findOneAndUpdate", async () => order);
  const gateway = refundGateway(t);
  gateway.payments.fetch = async () => payment({ status: "refunded", amount_refunded: 160000 });
  const { raw, signature } = signedWebhook(payment());
  await checkout.handleWebhook(raw, signature, gateway);
  assert.equal(gateway.createRefund.mock.callCount(), 0);
});

test("when completion wins the race against expiry, the order is reported completed", async (t) => {
  mockSession(t);
  const order = makeOrder();
  const winner = makeOrder({ paymentStatus: "completed", paymentId });
  t.mock.method(Order, "findOne", () => ({ session: async () => winner }));
  const unlock = t.mock.method(Cart, "findOneAndUpdate", async () => ({}));
  const result = await checkout.reconcileOrder(order, {
    orders: { fetchPayments: async () => ({ items: [] }) },
  }, now);
  assert.equal(result.status, "completed");
  assert.equal(unlock.mock.callCount(), 0);
});

test("an expired pending checkout is cancelled and a fresh one is started on retry", async (t) => {
  mockSession(t);
  // createCheckout reads the real clock, so use dates relative to it.
  const pending = makeOrder({
    checkoutExpiresAt: new Date(Date.now() - 60000),
    createdAt: new Date(Date.now() - 31 * 60000),
  });
  const staleCart = { _id: cartId, __v: 3, status: "checkout", items: [] };
  const freshCart = {
    _id: cartId,
    __v: 4,
    status: "active",
    items: [{
      productId: { _id: "507f1f77bcf86cd799439014", price: 1000, discountPercentage: 20,
        inStock: true, size: ["M"] },
      size: "M",
      quantity: 1,
    }],
  };
  let cartReads = 0;
  t.mock.method(Cart, "findOne", () => ({
    populate: async () => (cartReads++ === 0 ? staleCart : freshCart),
  }));
  t.mock.method(Order, "findOne", (filter) => filter.checkoutCartId
    ? Promise.resolve(pending) : { session: async () => pending });
  t.mock.method(Address, "findOne", async () => ({
    address: { id: () => ({ toObject: () => ({ name: "Customer" }) }) },
  }));
  const cartUpdates = [];
  t.mock.method(Cart, "findOneAndUpdate", async (filter, update) => {
    cartUpdates.push(update.$set.status);
    return {};
  });
  t.mock.method(Order, "create", async ([order]) => [{ ...order, id: String(order._id) }]);
  const create = t.mock.fn(async (options) => ({ id: "order_new456", amount: options.amount, currency: "INR" }));
  const result = await checkout.createCheckout(userId, addressId, {
    orders: { fetchPayments: async () => ({ items: [] }), create },
  });
  assert.equal(pending.paymentStatus, "cancelled");
  assert.deepEqual(cartUpdates, ["active", "checkout"]);
  assert.equal(create.mock.callCount(), 1);
  assert.equal(result.data.id, "order_new456");
  assert.equal(result.data.amount, 80000);
});


test("recovery cancels expired checkouts, refunds late captures and isolates failures", async (t) => {
  mockSession(t);
  const broken = makeOrder({ _id: "507f1f77bcf86cd7994390aa", razorpayOrderId: "order_broken" });
  const expired = makeOrder({ _id: "507f1f77bcf86cd7994390ab", razorpayOrderId: "order_expired" });
  const lateOrder = makeOrder({
    _id: "507f1f77bcf86cd7994390ac",
    razorpayOrderId: "order_late",
    paymentStatus: "cancelled",
    cancelledAt: minutesAgo(10),
  });
  const queries = [];
  const sorts = [];
  t.mock.method(Order, "find", (filter) => {
    queries.push(filter);
    const rows = filter.paymentStatus === "pending" ? [broken, expired] : [lateOrder];
    return { sort: (sort) => { sorts.push(sort); return { limit: async () => rows }; } };
  });
  t.mock.method(Order, "findOne", () => ({ session: async () => expired }));
  t.mock.method(Cart, "findOneAndUpdate", async () => ({}));
  t.mock.method(Order, "findOneAndUpdate", async () => lateOrder);
  const attempted = [];
  t.mock.method(Order, "updateOne", async (filter, update) => {
    attempted.push(String(filter._id));
    assert.equal(update.$set.recoveryAttemptedAt, now);
  });
  const gateway = refundGateway(t);
  gateway.orders = {
    fetchPayments: async (id) => {
      if (id === "order_broken") throw new Error("provider outage");
      if (id === "order_late") return { items: [payment({ order_id: "order_late" })] };
      return { items: [] };
    },
  };
  const summary = await checkout.runCheckoutRecovery(gateway, now);
  assert.deepEqual(summary, { completed: 0, cancelled: 1, refunded: 1, processing: 0, failed: 1 });
  assert.equal(gateway.createRefund.mock.callCount(), 1);
  assert.equal(expired.paymentStatus, "cancelled");
  assert.ok(queries[0].$or.some((clause) => clause.checkoutExpiresAt));
  assert.equal(queries[1].refundStatus.$ne, "processed");
  assert.equal(queries[1].$and[0].$or.length, 3);
  // Least recently attempted orders go first, and every attempt is recorded.
  assert.deepEqual(Object.keys(sorts[0]), ["recoveryAttemptedAt", "createdAt"]);
  assert.deepEqual(attempted.sort(), [broken._id, expired._id, lateOrder._id].sort());
});

test("the refund sweep keeps checking cancelled orders for up to seven days", async (t) => {
  let filter;
  t.mock.method(Order, "find", (query) => {
    if (query.paymentStatus === "cancelled") filter = query;
    return { sort: () => ({ limit: async () => [] }) };
  });
  await checkout.runCheckoutRecovery({ orders: {}, payments: {} }, now);
  const earliest = filter.cancelledAt.$gte.getTime();
  assert.equal(now.getTime() - earliest, 7 * 24 * 60 * 60 * 1000);
});


test("only paid checkout orders and legacy orders appear in a customer's orders", async (t) => {
  const controller = require("../controllers/orderController");
  let captured;
  t.mock.method(Order, "find", (filter) => {
    captured = filter;
    const query = { select: () => query, populate: () => query, sort: async () => [] };
    return query;
  });
  let body;
  await controller.getOrders({ user: { id: userId } }, {
    status() { return this; },
    json(value) { body = value; return this; },
  }, assert.ifError);
  assert.deepEqual(captured.$or, [
    { razorpayOrderId: { $exists: false } },
    { paymentStatus: "completed" },
  ]);
  assert.deepEqual(body, { orders: [] });
});

