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
const express = require("express");
const jwt = require("jsonwebtoken");

const userId = "507f1f77bcf86cd799439011";
const addressId = "507f1f77bcf86cd799439012";
const cartId = "507f1f77bcf86cd799439013";
const paymentId = "pay_test123";
const providerOrderId = "order_test123";
const originalKey = process.env.KEY_SECRET;
const originalWebhookKey = process.env.RAZORPAY_WEBHOOK_SECRET;

afterEach(() => {
  if (originalKey === undefined) delete process.env.KEY_SECRET;
  else process.env.KEY_SECRET = originalKey;
  if (originalWebhookKey === undefined) delete process.env.RAZORPAY_WEBHOOK_SECRET;
  else process.env.RAZORPAY_WEBHOOK_SECRET = originalWebhookKey;
});

const cartFixture = () => ({
  _id: cartId,
  __v: 1,
  status: "active",
  items: [{
    productId: {
      _id: "507f1f77bcf86cd799439014",
      price: 1000,
      mrp: 1,
      discountPercentage: 20,
      inStock: true,
      size: ["M", "L"],
    },
    size: "M",
    quantity: 2,
  }],
});

const orderFixture = () => ({
  _id: "507f1f77bcf86cd799439015",
  user: userId,
  checkoutCartId: cartId,
  addressId,
  razorpayOrderId: providerOrderId,
  checkoutExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
  amountMinor: 160000,
  totalAmount: 1600,
  originalTotal: 2000,
  currency: "INR",
  paymentStatus: "pending",
});

const paymentFixture = () => ({
  id: paymentId,
  order_id: providerOrderId,
  amount: 160000,
  currency: "INR",
  status: "captured",
  captured: true,
  amount_refunded: 0,
});

const mockSession = (t) => {
  const session = {
    withTransaction: t.mock.fn(async (fn) => fn()),
    endSession: t.mock.fn(async () => {}),
  };
  t.mock.method(mongoose, "startSession", async () => session);
  return session;
};

test("quote uses stored prices and discount, not the stale discounted field", () => {
  const quote = checkout.quoteCart(cartFixture());
  assert.equal(quote.amountMinor, 160000);
  assert.equal(quote.originalTotal, 2000);
  assert.equal(quote.items[0].payablePrice, 800);
  assert.equal(quote.items[0].purchasedQty, 2);
  const fractional = cartFixture();
  fractional.items[0].productId.price = 999;
  fractional.items[0].productId.discountPercentage = 15;
  assert.equal(checkout.quoteCart(fractional).amountMinor, 169800);
});

test("quote rejects invalid quantities, sizes, unavailable products and prices", () => {
  for (const modify of [
    (cart) => { cart.items[0].quantity = -1; },
    (cart) => { cart.items[0].quantity = 1.5; },
    (cart) => { cart.items[0].size = "XL"; },
    (cart) => { cart.items[0].productId.inStock = false; },
    (cart) => { cart.items[0].productId = null; },
    (cart) => { cart.items[0].productId.price = NaN; },
    (cart) => { cart.items[0].productId.discountPercentage = 101; },
  ]) {
    const cart = cartFixture();
    modify(cart);
    assert.throws(() => checkout.quoteCart(cart));
  }
  assert.throws(() => checkout.quoteCart({ items: [] }));
});

test("checkout rejects foreign addresses without creating a provider order", async (t) => {
  t.mock.method(Cart, "findOne", () => ({ populate: async () => cartFixture() }));
  t.mock.method(Address, "findOne", async (filter) => {
    assert.equal(filter.userId, userId);
    assert.equal(filter["address._id"], addressId);
    return null;
  });
  const create = t.mock.fn();
  await assert.rejects(checkout.createCheckout(userId, addressId, {
    orders: { create },
  }), { statusCode: 404 });
  assert.equal(create.mock.callCount(), 0);
});

test("checkout sends server total and persists pending snapshot with versioned cart lock", async (t) => {
  const session = mockSession(t);
  const cart = cartFixture();
  t.mock.method(Cart, "findOne", () => ({ populate: async () => cart }));
  t.mock.method(Address, "findOne", async () => ({
    address: { id: () => ({ toObject: () => ({ name: "Test customer" }) }) },
  }));
  t.mock.method(Cart, "findOneAndUpdate", async (filter, update, options) => {
    assert.equal(filter._id, cartId);
    assert.equal(filter.__v, 1);
    assert.equal(filter.status, "active");
    assert.equal(update.$set.status, "checkout");
    assert.equal(update.$inc.__v, 1);
    assert.equal(options.session, session);
    return cart;
  });
  t.mock.method(Order, "create", async ([order], options) => {
    assert.equal(options.session, session);
    assert.equal(order.paymentStatus, "pending");
    assert.equal(order.items[0].payablePrice, 800);
    assert.equal(order.addressSnapshot.name, "Test customer");
    assert.equal(order.amountMinor, 160000);
    return [{ ...order, id: String(order._id) }];
  });
  const result = await checkout.createCheckout(userId, addressId, {
    orders: { create: async (options) => {
      assert.equal(options.amount, 160000);
      assert.equal(options.currency, "INR");
      return { id: providerOrderId, amount: options.amount, currency: "INR" };
    } },
  });
  assert.equal(result.data.amount, 160000);
  assert.equal(result.prices.totalMRP, 1600);
  assert.equal(session.endSession.mock.callCount(), 1);
});

test("a concurrent cart edit prevents binding the checkout to the changed cart", async (t) => {
  mockSession(t);
  t.mock.method(Cart, "findOne", () => ({ populate: async () => cartFixture() }));
  t.mock.method(Address, "findOne", async () => ({
    address: { id: () => ({ toObject: () => ({}) }) },
  }));
  t.mock.method(Cart, "findOneAndUpdate", async () => null);
  const create = t.mock.method(Order, "create", async () => {
    throw new Error("Must not save changed-cart checkout");
  });
  await assert.rejects(checkout.createCheckout(userId, addressId, {
    orders: { create: async () => ({ id: providerOrderId, amount: 160000, currency: "INR" }) },
  }), { statusCode: 409 });
  assert.equal(create.mock.callCount(), 0);
});

test("retrying a pending checkout reuses its provider order", async (t) => {
  t.mock.method(Cart, "findOne", () => ({
    populate: async () => ({ ...cartFixture(), status: "checkout" }),
  }));
  t.mock.method(Order, "findOne", async () => orderFixture());
  const create = t.mock.fn();
  const response = await checkout.createCheckout(userId, addressId, {
    orders: { create, fetchPayments: async () => ({ items: [] }) },
  });
  assert.equal(create.mock.callCount(), 0);
  assert.equal(response.data.id, providerOrderId);
});

test("verification requires ownership and rejects invalid signature before provider lookup", async (t) => {
  process.env.KEY_SECRET = "test-only-secret";
  const fetch = t.mock.fn();
  const body = {
    razorpay_order_id: providerOrderId,
    razorpay_payment_id: paymentId,
    razorpay_signature: "bad",
  };
  t.mock.method(Order, "findOne", async (filter) => {
    assert.equal(filter.user, userId);
    return null;
  });
  await assert.rejects(checkout.verifyCheckout(userId, body, {
    payments: { fetch },
  }), { statusCode: 404 });
  t.mock.method(Order, "findOne", async () => orderFixture());
  await assert.rejects(checkout.verifyCheckout(userId, body, {
    payments: { fetch },
  }), { statusCode: 400 });
  assert.equal(fetch.mock.callCount(), 0);
});

test("verification rejects wrong amount, currency, order, capture and refunded payments", async (t) => {
  process.env.KEY_SECRET = "test-only-secret";
  t.mock.method(Order, "findOne", async () => orderFixture());
  const body = {
    razorpay_order_id: providerOrderId,
    razorpay_payment_id: paymentId,
    razorpay_signature: crypto.createHmac("sha256", process.env.KEY_SECRET)
      .update(`${providerOrderId}|${paymentId}`).digest("hex"),
  };
  const startSession = t.mock.method(mongoose, "startSession", async () => {
    throw new Error("Invalid payment must not modify database");
  });
  for (const mismatch of [
    { amount: 1 }, { currency: "USD" }, { order_id: "order_other" },
    { id: "pay_other" }, { status: "authorized", captured: false },
    { amount_refunded: 100 },
  ]) {
    await assert.rejects(checkout.verifyCheckout(userId, body, {
      payments: { fetch: async () => ({ ...paymentFixture(), ...mismatch }) },
    }), { statusCode: 409 });
  }
  assert.equal(startSession.mock.callCount(), 0);
});

test("captured payment completes transactionally and duplicate callbacks do not repeat cart update", async (t) => {
  const session = mockSession(t);
  const order = orderFixture();
  order.save = t.mock.fn(async ({ session: saveSession }) => {
    assert.equal(saveSession, session);
    return order;
  });
  t.mock.method(Order, "findOne", () => ({ session: async () => order }));
  const update = t.mock.method(Cart, "findOneAndUpdate", async (filter, change, options) => {
    assert.equal(filter._id, cartId);
    assert.equal(filter.user, userId);
    assert.equal(filter.status, "checkout");
    assert.equal(change.$set.status, "ordered");
    assert.equal(options.session, session);
    return {};
  });
  const gateway = { payments: { fetch: async () => paymentFixture() } };
  const first = await checkout.completePayment(order, paymentId, gateway);
  const second = await checkout.completePayment(order, paymentId, gateway);
  assert.equal(first.paymentStatus, "completed");
  assert.equal(second.paymentId, paymentId);
  assert.equal(update.mock.callCount(), 1);
  assert.equal(order.save.mock.callCount(), 1);
});

test("webhook verifies raw body and reconciles capture without a browser callback", async (t) => {
  process.env.RAZORPAY_WEBHOOK_SECRET = "test-webhook-secret";
  mockSession(t);
  const order = orderFixture();
  order.save = async () => order;
  t.mock.method(Order, "findOne", (filter) => filter.razorpayOrderId
    ? Promise.resolve(order) : { session: async () => order });
  t.mock.method(Cart, "findOneAndUpdate", async () => ({}));
  const raw = Buffer.from(JSON.stringify({
    event: "payment.captured",
    payload: { payment: { entity: paymentFixture() } },
  }));
  const signature = crypto.createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET)
    .update(raw).digest("hex");
  const gateway = { payments: { fetch: async () => paymentFixture() } };
  await assert.rejects(checkout.handleWebhook(Buffer.concat([raw, Buffer.from(" ")]),
    signature, gateway), { statusCode: 400 });
  await checkout.handleWebhook(raw, signature, gateway);
  assert.equal(order.paymentStatus, "completed");
  assert.equal(order.paymentId, paymentId);
});

test("payment routes require authentication and ignore client totals and payment status", async (t) => {
  const secret = process.env.JWT_ACCESS_SECRET_KEY;
  process.env.JWT_ACCESS_SECRET_KEY = "test-auth-secret";
  t.after(() => {
    if (secret === undefined) delete process.env.JWT_ACCESS_SECRET_KEY;
    else process.env.JWT_ACCESS_SECRET_KEY = secret;
  });
  const app = express();
  app.use(express.json());
  app.use("/payment", require("../routes/payments"));
  const create = t.mock.method(checkout, "createCheckout", async (...args) => {
    assert.deepEqual(args, [userId, addressId]);
    return { data: { amount: 160000 } };
  });
  const server = app.listen(0, "127.0.0.1");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const body = JSON.stringify({ addressId, amount: 1, paymentStatus: "completed" });
  const unauthenticated = await fetch(`${base}/payment/orders`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body,
  });
  assert.equal(unauthenticated.status, 401);
  const unauthorizedVerify = await fetch(`${base}/payment/verify`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
  });
  assert.equal(unauthorizedVerify.status, 401);
  assert.equal(create.mock.callCount(), 0);
  const authorized = await fetch(`${base}/payment/orders`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${jwt.sign({ id: userId }, process.env.JWT_ACCESS_SECRET_KEY)}`,
    },
    body,
  });
  assert.equal(authorized.status, 200);
  assert.equal((await authorized.json()).data.amount, 160000);
});

test("direct paid-order creation is rejected instead of trusting the request", async () => {
  const controller = require("../controllers/orderController");
  const error = await new Promise((resolve) => {
    controller.createOrder({ body: { totalAmount: 1, paymentStatus: "completed" } }, {}, resolve);
  });
  assert.equal(error.statusCode, 410);
});

test("cart modifications reject a pending checkout before attempting writes", async (t) => {
  const service = require("../services/cartServices");
  const controller = require("../controllers/cartController");
  t.mock.method(service, "cart", async () => ({ status: "checkout" }));
  const productLookup = t.mock.method(require("../models/Product"), "findById", async () => {
    throw new Error("Locked cart must not be modified");
  });
  for (const handler of [
    controller.addItemToCart,
    controller.deleteItemInCart,
    controller.updateCartItemSizeAndQuantity,
  ]) {
    let status;
    let response;
    await handler({ user: { id: userId }, body: {} }, {
      status(value) { status = value; return this; },
      json(value) { response = value; return this; },
    });
    assert.equal(status, 409);
    assert.match(response.message, /locked|payment/);
  }
  assert.equal(productLookup.mock.callCount(), 0);
});
