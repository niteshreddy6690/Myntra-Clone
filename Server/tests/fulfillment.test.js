const { test } = require("node:test");
const assert = require("node:assert/strict");
const Refund = require("../models/Refund");
const fulfillment = require("../services/fulfillmentServices");
const refunds = require("../services/refundServices");
const adminController = require("../controllers/adminOrderController");

const ORDER = "507f1f77bcf86cd799439015";
const ITEM = "507f1f77bcf86cd7994393a1";

test("partial returns refund proportionally and the last unit takes the remainder", () => {
  const item = { purchasedQty: 3, lineTotalMinor: 100000, refundedQty: 0, refundedMinor: 0 };
  const first = fulfillment.refundForUnits(item, 1);
  assert.equal(first, 33333);
  item.refundedQty = 1;
  item.refundedMinor = first;
  const second = fulfillment.refundForUnits(item, 1);
  item.refundedQty = 2;
  item.refundedMinor += second;
  const last = fulfillment.refundForUnits(item, 1);
  assert.equal(first + second + last, 100000);
  item.refundedQty = 3;
  assert.throws(() => fulfillment.refundForUnits(item, 1), { statusCode: 409 });
});

test("refunds use the amount actually paid, including legacy orders", () => {
  assert.equal(fulfillment.linePaidMinor({ lineTotalMinor: 64000, payablePrice: 800, purchasedQty: 1 }), 64000);
  assert.equal(fulfillment.linePaidMinor({ payablePrice: 799.5, purchasedQty: 2 }), 159900);
  assert.equal(refunds.paidMinor({ amountMinor: 174600, totalAmount: 1 }), 174600);
  assert.equal(refunds.paidMinor({ totalAmount: 1746 }), 174600);
});

test("status follows the stored state, then the legacy timeline", () => {
  assert.equal(fulfillment.currentStatus({ fulfillmentStatus: "packed", orderStatus: [] }), "packed");
  assert.equal(fulfillment.currentStatus({ orderStatus: [{ type: "ordered" }, { type: "shipped" }] }), "shipped");
  assert.equal(fulfillment.currentStatus({ orderStatus: [] }), "ordered");
  assert.deepEqual(fulfillment.TRANSITIONS.shipped, ["delivered"]);
  assert.ok(!fulfillment.CANCELLABLE.includes("shipped"));
});

test("a refund can never exceed what was paid", async (t) => {
  const create = t.mock.method(Refund, "create", async ([doc]) => [doc]);
  const order = { _id: ORDER, user: "u1", amountMinor: 1000, refundedMinor: 600, paymentId: "pay_1" };
  await assert.rejects(refunds.recordRefund(order, { amountMinor: 401, reason: "return" }, {}), { statusCode: 409 });
  await assert.rejects(refunds.recordRefund(order, { amountMinor: 0, reason: "return" }, {}), { statusCode: 400 });
  const refund = await refunds.recordRefund(order, { amountMinor: 400, reason: "return" }, {});
  assert.equal(order.refundedMinor, 1000);
  assert.equal(refund.status, "requested");
  assert.equal(create.mock.callCount(), 1);
  const legacy = await refunds.recordRefund({ _id: ORDER, user: "u1", totalAmount: 5 },
    { amountMinor: 500, reason: "cancellation" }, {});
  assert.equal(legacy.status, "manual");
});

// In-memory stand-in for the refund collection that honours the lease conditions.
const refundStore = (t, overrides = {}) => {
  const doc = { _id: "r1", orderId: ORDER, paymentId: "pay_1", amountMinor: 5000, reason: "return",
    attempt: 0, status: "requested", ...overrides };
  const matches = (filter, now) => {
    if (filter.lockToken !== undefined) return doc.lockToken === filter.lockToken;
    const lockFree = !doc.lockedUntil || doc.lockedUntil <= now;
    return filter.status.$in.includes(doc.status) && lockFree;
  };
  t.mock.method(Refund, "findById", async () => ({ ...doc }));
  t.mock.method(Refund, "findOneAndUpdate", async (filter, update) => {
    if (!matches(filter, filter.$or ? filter.$or[2].lockedUntil.$lte : null)) return null;
    Object.assign(doc, update.$set || {});
    for (const key of Object.keys(update.$unset || {})) delete doc[key];
    return { ...doc };
  });
  return doc;
};

test("refund submission is idempotent per attempt and tracks provider status", async (t) => {
  const doc = refundStore(t);
  const createRefund = t.mock.fn(async () => ({ id: "rfnd_1", status: "pending" }));
  const gateway = { createRefund, payments: { fetchRefund: async () => ({ status: "processed" }) } };
  await refunds.submitRefund("r1", gateway);
  assert.deepEqual(createRefund.mock.calls[0].arguments.slice(1), [
    { amount: 5000, speed: "normal", notes: { order_id: ORDER, reason: "return" } }, "rf_r1_0",
  ]);
  assert.equal(doc.status, "pending");
  assert.equal(doc.lockToken, undefined);
  await refunds.submitRefund("r1", gateway);
  assert.equal(doc.status, "processed");
  assert.ok(doc.processedAt);
  await refunds.submitRefund("r1", gateway);
  assert.equal(createRefund.mock.callCount(), 1);
});

test("a failed provider refund is retried with a new key, then escalated", async (t) => {
  const doc = refundStore(t, { status: "pending", providerRefundId: "rfnd_x" });
  const createRefund = t.mock.fn(async () => ({ id: "rfnd_next", status: "pending" }));
  const gateway = { createRefund, payments: { fetchRefund: async () => ({ status: "failed" }) } };
  await refunds.submitRefund("r1", gateway);
  assert.equal(doc.attempt, 1);
  assert.equal(createRefund.mock.calls[0].arguments[2], "rf_r1_1");
  doc.attempt = refunds.MAX_ATTEMPTS - 1;
  await refunds.submitRefund("r1", gateway);
  assert.equal(doc.status, "failed");
  assert.equal(createRefund.mock.callCount(), 1);
});

test("while one worker holds the lease, another worker makes no provider calls", async (t) => {
  const doc = refundStore(t);
  let release;
  const slow = new Promise((resolve) => { release = resolve; });
  const createRefund = t.mock.fn(async () => { await slow; return { id: "rfnd_1", status: "pending" }; });
  const first = refunds.submitRefund("r1", { createRefund });
  await new Promise((resolve) => setImmediate(resolve));
  const second = await refunds.submitRefund("r1", { createRefund });
  assert.equal(createRefund.mock.callCount(), 1);
  assert.equal(second.status, "requested");
  release();
  await first;
  assert.equal(doc.providerRefundId, "rfnd_1");
});

test("a stale result from an expired lease cannot overwrite a newer one", async (t) => {
  const doc = refundStore(t);
  let release;
  const slow = new Promise((resolve) => { release = resolve; });
  const stale = refunds.submitRefund("r1", {
    createRefund: async () => { await slow; return { id: "rfnd_stale", status: "pending" }; },
  });
  await new Promise((resolve) => setImmediate(resolve));
  // The lease expires; a second worker takes over and the refund completes.
  const later = new Date(Date.now() + 3 * 60 * 1000);
  await refunds.submitRefund("r1", { createRefund: async () => ({ id: "rfnd_new", status: "processed" }) }, later);
  assert.equal(doc.status, "processed");
  release();
  await stale;
  assert.equal(doc.status, "processed");
  assert.equal(doc.providerRefundId, "rfnd_new");
});

test("a provider outage leaves the refund queued for the sweep without leaking details", async (t) => {
  const doc = refundStore(t);
  await refunds.submitRefund("r1", {
    createRefund: async () => { throw Object.assign(new Error("socket"), { name: "FetchError" }); },
  });
  assert.equal(doc.status, "requested");
  assert.equal(doc.lastError, "FetchError");
  assert.equal(doc.lockToken, undefined);
  assert.ok(doc.lastCheckedAt);
});

test("restocking aborts when an order references a missing variant", async (t) => {
  const inventory = require("../services/inventoryServices");
  const ProductVariant = require("../models/ProductVariant");
  t.mock.method(ProductVariant, "findOneAndUpdate", async () => null);
  await assert.rejects(inventory.restockLines([{ variantId: "507f1f77bcf86cd7994390a1", quantity: 1 }],
    { reason: "return" }, {}), { statusCode: 409, message: /no longer exists/ });
});

test("legacy delivered orders use their timeline date for the return window", () => {
  const day = 24 * 60 * 60 * 1000;
  const now = new Date("2026-12-05T00:00:00Z");
  const legacy = (daysAgo) => ({ paymentStatus: "completed",
    orderStatus: [{ type: "ordered" }, { type: "delivered", date: new Date(now - daysAgo * day) }] });
  assert.equal(fulfillment.canReturn(legacy(3), now), true);
  assert.equal(fulfillment.canReturn(legacy(15), now), false);
  assert.equal(fulfillment.canReturn({ paymentStatus: "completed", fulfillmentStatus: "shipped",
    orderStatus: [] }, now), false);
});

test("customers only receive display fields, never internal ones", async (t) => {
  const Product = require("../models/Product");
  const ReturnRequest = require("../models/ReturnRequest");
  const { orderView } = require("../services/orderViewServices");
  t.mock.method(Refund, "find", () => ({ sort: () => ({ lean: async () => [{
    _id: "rf1", reason: "cancellation", status: "processed", amountMinor: 5000, createdAt: new Date(),
    processedAt: new Date(), bankReference: "ARN123", paymentId: "pay_secret", providerRefundId: "rfnd_secret",
    lockToken: "x", lastError: "internal" }] }) }));
  t.mock.method(ReturnRequest, "find", () => ({ sort: () => ({ lean: async () => [{
    _id: "ret1", status: "requested", items: [], adminNote: "internal note", history: [{ actor: "admin" }] }] }) }));
  t.mock.method(Product, "find", () => ({ select: () => ({ lean: async () => [] }) }));
  const view = await orderView({
    _id: ORDER, user: "u1", paymentStatus: "completed", fulfillmentStatus: "cancelled", createdAt: new Date(),
    amountMinor: 5000, paymentId: "pay_secret", razorpayOrderId: "order_secret", couponId: "c1",
    statusHistory: [{ actor: "admin", note: "internal" }], paymentMethod: { method: "upi" },
    orderStatus: [{ type: "cancelled", date: new Date() }], items: [],
  });
  const text = JSON.stringify(view);
  for (const hidden of ["pay_secret", "order_secret", "rfnd_secret", "internal", "lockToken", "statusHistory", "couponId", '"user"']) {
    assert.ok(!text.includes(hidden), hidden);
  }
  assert.equal(view.refunds[0].bankReference, "ARN123");
  assert.equal(view.refunds[0].destination, "Added to UPI");
});

test("return requests are validated before touching the database", async () => {
  const bad = [
    undefined, [], Array.from({ length: 21 }, () => ({ itemId: ITEM, quantity: 1, reason: "damaged" })),
    [{ itemId: "x", quantity: 1, reason: "damaged" }],
    [{ itemId: ITEM, quantity: 0, reason: "damaged" }],
    [{ itemId: ITEM, quantity: 1.5, reason: "damaged" }],
    [{ itemId: ITEM, quantity: 1, reason: "free stuff" }],
    [{ itemId: ITEM, quantity: 1, reason: "damaged" }, { itemId: ITEM, quantity: 1, reason: "damaged" }],
  ];
  for (const items of bad) {
    await assert.rejects(fulfillment.requestReturn(ORDER, "u1", { items }), { statusCode: 400 });
  }
  await assert.rejects(fulfillment.requestReturn(ORDER, "u1", {
    items: [{ itemId: ITEM, quantity: 1, reason: "damaged" }], comment: "x".repeat(501),
  }), { statusCode: 400 });
  await assert.rejects(fulfillment.requestReturn("bad", "u1", {}), { statusCode: 400 });
});

test("status updates validate input, and shipping requires tracking details", async () => {
  await assert.rejects(fulfillment.updateStatus(ORDER, { status: "teleported" }), { statusCode: 400 });
  await assert.rejects(fulfillment.updateStatus(ORDER, { status: "shipped", carrier: "Delhivery" }),
    { statusCode: 400, message: /trackingNumber/ });
  await assert.rejects(fulfillment.updateStatus(ORDER, { status: "shipped", carrier: " ", trackingNumber: "T1" }),
    { statusCode: 400, message: /carrier/ });
  await assert.rejects(fulfillment.updateStatus(ORDER, { status: "packed", note: 5 }), { statusCode: 400 });
  await assert.rejects(fulfillment.reviewReturn(ORDER, { action: "refund_everything" }), { statusCode: 400 });
  await assert.rejects(fulfillment.reviewReturn(ORDER, { action: "receive", restock: [] }), { statusCode: 400 });
});

const run = (handler, req) => new Promise((resolve) => {
  const res = { status(code) { this.code = code; return this; }, json(body) { resolve({ code: this.code, body }); return this; } };
  handler(req, res, (error) => resolve({ error }));
});

test("admin lists reject unknown status filters", async () => {
  for (const handler of [adminController.listOrders, adminController.listReturns, adminController.listRefunds]) {
    const { error } = await run(handler, { query: { status: "$where" } });
    assert.equal(error.statusCode, 400);
  }
});

test("order view describes payment methods without exposing card numbers", () => {
  const { describeMethod } = require("../services/orderViewServices");
  assert.equal(describeMethod({ method: "card", bank: "State Bank of India", network: "Visa", last4: "1420" }),
    "State Bank of India Visa card ending 1420");
  assert.equal(describeMethod({ method: "upi" }), "UPI");
  assert.equal(describeMethod({ method: "netbanking", bank: "HDFC" }), "HDFC net banking");
  assert.equal(describeMethod(undefined), "original payment method");
});

test("each item shows its latest event: refund, return, then order status", () => {
  const { itemStatus } = require("../services/orderViewServices");
  const order = { createdAt: new Date("2026-12-01"), fulfillmentStatus: "delivered",
    orderStatus: [{ type: "ordered", date: new Date("2026-12-01") }, { type: "delivered", date: new Date("2026-12-04") }] };
  const item = { _id: "i1" };
  assert.equal(itemStatus(item, order, [], []).title, "Delivered on");
  const ret = { _id: "ret1", status: "approved", updatedAt: new Date("2026-12-05"), items: [{ orderItemId: "i1" }], refundId: "rf1" };
  assert.equal(itemStatus(item, order, [], [ret]).title, "Return approved on");
  const refund = { _id: "rf1", reason: "return", status: "processed", processedAt: new Date("2026-12-09"), createdAt: new Date("2026-12-06") };
  const credited = itemStatus(item, order, [refund], [{ ...ret, status: "received" }]);
  assert.equal(credited.title, "Refund got credited on");
  assert.equal(credited.code, "refunded");
  assert.equal(itemStatus({ _id: "other" }, order, [refund], [{ ...ret, status: "received" }]).title, "Delivered on");
});
