const { test } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const Cart = require("../models/Cart");
const Order = require("../models/Order");
const Address = require("../models/Address");
const Wishlist = require("../models/Wishlist");
const Promotion = require("../models/Promotion");
const inventory = require("../services/inventoryServices");
const checkout = require("../services/checkoutServices");
const cartService = require("../services/cartServices");
const controller = require("../controllers/cartController");

const userId = "507f1f77bcf86cd799439011";
const addressId = "507f1f77bcf86cd799439012";
const cartId = "507f1f77bcf86cd799439013";
const productId = "507f1f77bcf86cd799439014";
const sizeId = "507f1f77bcf86cd799439015";
const firstId = "507f1f77bcf86cd799439016";
const secondId = "507f1f77bcf86cd799439017";

const item = (id, selected = true) => ({
  _id: id, productId: { _id: productId, brand: "Brand", name: "Shirt" },
  size: "M", variantId: sizeId, quantity: 1, selected,
});
const sessionFor = (t) => {
  const session = {
    withTransaction: async (fn) => fn(),
    endSession: t.mock.fn(async () => {}),
  };
  t.mock.method(mongoose, "startSession", async () => session);
  return session;
};
const call = (handler, body) => new Promise((resolve) => handler({ user: { id: userId }, body }, {
  status(code) { this.code = code; return this; },
  json(data) { resolve({ code: this.code, data }); },
}));

test("selection changes only owned cart lines and rejects locked carts or unknown ids", async (t) => {
  const cart = { status: "active", items: [item(firstId), item(secondId)], save: t.mock.fn(async () => {}) };
  t.mock.method(cartService, "cart", async (user) => {
    assert.equal(user, userId);
    return cart;
  });
  assert.equal((await call(controller.updateSelection, { itemIds: [firstId], selected: false })).code, 200);
  assert.equal(cart.items[0].selected, false);
  assert.equal(cart.items[1].selected, true);
  assert.equal((await call(controller.updateSelection, { itemIds: ["507f1f77bcf86cd799439099"], selected: false })).code, 404);
  cart.status = "checkout";
  assert.equal((await call(controller.updateSelection, { itemIds: [firstId], selected: true })).code, 409);
  assert.equal(cart.save.mock.callCount(), 1);
});

test("bulk wishlist action adds each product once and removes only requested lines transactionally", async (t) => {
  const session = sessionFor(t);
  const cart = {
    status: "active",
    items: [{ ...item(firstId), productId }, { ...item(secondId), productId }],
    save: t.mock.fn(async (options) => assert.equal(options.session, session)),
  };
  t.mock.method(Cart, "findOne", (query) => {
    assert.equal(query.user, userId);
    return { session: async () => cart };
  });
  const add = t.mock.method(Wishlist, "updateOne", async (query, update, options) => {
    assert.deepEqual(query, { user: userId, wishlistProduct: productId });
    assert.equal(options.upsert, true);
    assert.equal(options.session, session);
  });
  const response = await call(controller.bulkAction, { itemIds: [firstId], action: "wishlist" });
  assert.equal(response.code, 200);
  assert.deepEqual(cart.items.map((line) => line._id), [secondId]);
  assert.equal(add.mock.callCount(), 1);
  assert.equal(cart.save.mock.callCount(), 1);
  assert.equal(session.endSession.mock.callCount(), 1);
});

test("bulk actions reject foreign ids and a bag locked for payment", async (t) => {
  sessionFor(t);
  const cart = { status: "active", items: [item(firstId)], save: t.mock.fn() };
  t.mock.method(Cart, "findOne", () => ({ session: async () => cart }));
  const add = t.mock.method(Wishlist, "updateOne", async () => {});
  assert.equal((await call(controller.bulkAction, { itemIds: [secondId], action: "wishlist" })).code, 404);
  cart.status = "checkout";
  assert.equal((await call(controller.bulkAction, { itemIds: [firstId], action: "remove" })).code, 409);
  assert.equal(add.mock.callCount(), 0);
  assert.equal(cart.save.mock.callCount(), 0);
});

test("checkout prices, reserves and snapshots only selected items", async (t) => {
  const session = sessionFor(t);
  const cart = { _id: cartId, __v: 1, status: "active", items: [item(firstId), item(secondId, false)] };
  t.mock.method(Cart, "findOne", () => ({ populate: async () => cart }));
  t.mock.method(Address, "findOne", async () => ({ address: { id: () => ({ toObject: () => ({}) }) } }));
  const resolve = t.mock.method(inventory, "resolveVariant", async () => ({
    _id: sizeId, size: "M", sku: "SKU", isActive: true, onHand: 5, reserved: 0,
    mrpMinor: 2000, sellingPriceMinor: 1000, variantId: { isActive: true, color: "red" },
  }));
  t.mock.method(Promotion, "find", async () => []);
  t.mock.method(Cart, "findOneAndUpdate", async (filter, update, options) => {
    assert.equal(filter.__v, 1);
    assert.equal(options.session, session);
    return cart;
  });
  const reserve = t.mock.method(inventory, "reserveStock", async () => {});
  let saved;
  t.mock.method(Order, "create", async ([order]) => {
    saved = order;
    return [{ ...order, id: String(order._id) }];
  });
  const gateway = { orders: { create: async ({ amount, currency }) => ({ id: "order_test", amount, currency }) } };
  const result = await checkout.createCheckout(userId, addressId, gateway);
  assert.equal(result.data.amount, 1000);
  assert.deepEqual(saved.checkoutItemIds, [firstId]);
  assert.equal(saved.items.length, 1);
  assert.equal(resolve.mock.callCount(), 1);
  assert.deepEqual(reserve.mock.calls[0].arguments[0], [{ variantId: sizeId, quantity: 1 }]);
});

test("checkout rejects an empty selection before creating a provider order", async (t) => {
  const cart = { status: "active", items: [item(firstId, false)] };
  t.mock.method(Cart, "findOne", () => ({ populate: async () => cart }));
  t.mock.method(Address, "findOne", async () => ({ address: { id: () => ({}) } }));
  const create = t.mock.fn();
  await assert.rejects(checkout.createCheckout(userId, addressId, { orders: { create } }), { statusCode: 400 });
  assert.equal(create.mock.callCount(), 0);
});

test("a completed partial checkout preserves unselected items exactly once", async (t) => {
  const session = sessionFor(t);
  const order = {
    _id: "507f1f77bcf86cd799439018", user: userId, checkoutCartId: cartId,
    checkoutItemIds: [firstId], items: [{ variantId: sizeId, purchasedQty: 1 }],
    paymentStatus: "pending", razorpayOrderId: "order_test", amountMinor: 1000, currency: "INR",
    save: t.mock.fn(async function () { return this; }),
  };
  t.mock.method(Order, "findOne", () => ({ session: async () => order }));
  t.mock.method(Cart, "findOneAndUpdate", async () => ({
    items: [{ ...item(firstId), productId }, { ...item(secondId, false), productId }],
  }));
  const create = t.mock.method(Cart, "create", async ([newCart], options) => {
    assert.equal(options.session, session);
    assert.deepEqual(newCart.items, [{ productId, size: "M", variantId: sizeId, quantity: 1, selected: false }]);
    return [newCart];
  });
  const commit = t.mock.method(inventory, "commitStock", async () => {});
  const gateway = { payments: { fetch: async () => ({
    id: "pay_test", order_id: "order_test", amount: 1000, currency: "INR",
    status: "captured", captured: true, amount_refunded: 0,
  }) } };
  await checkout.completePayment(order, "pay_test", gateway);
  await checkout.completePayment(order, "pay_test", gateway);
  assert.equal(create.mock.callCount(), 1);
  assert.equal(commit.mock.callCount(), 1);
});
