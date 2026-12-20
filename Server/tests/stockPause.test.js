const { test } = require("node:test");
const assert = require("node:assert/strict");
const ProductVariant = require("../models/ProductVariant");
const ProductSize = require("../models/ProductSize");
const StockMovement = require("../models/StockMovement");
const Promotion = require("../models/Promotion");
const inventory = require("../services/inventoryServices");
const catalog = require("../services/catalogServices");
const checkout = require("../services/checkoutServices");
const controller = require("../controllers/variantController");
const cartController = require("../controllers/cartController");
const cartService = require("../services/cartServices");
const Product = require("../models/Product");
const ApiError = require("../utils/ApiError");

const productId = "507f1f77bcf86cd799439014";
const colorId = "507f1f77bcf86cd799439015";
const sizeId = "507f1f77bcf86cd799439016";
const parent = (overrides = {}) => ({ _id: colorId, productId, color: "red", isActive: true, images: [], ...overrides });
const size = (overrides = {}) => ({
  _id: sizeId, productId, variantId: parent(), size: "M", sku: "RED-M", isActive: true,
  onHand: 10, reserved: 2, mrpMinor: 2000, sellingPriceMinor: 1000, ...overrides,
});
const run = (handler, req) => new Promise((resolve) => handler(req, {
  status(code) { this.code = code; return this; },
  json(body) { resolve({ code: this.code, body }); },
}, (error) => resolve({ error })));

test("catalog keeps paused options visible but unavailable, including legacy records", async (t) => {
  const variants = [parent(), parent({ _id: "blue", color: "blue", salesPaused: true })];
  const sizes = [
    size({ variantId: colorId }),
    size({ _id: "paused", variantId: colorId, size: "L", salesPaused: true }),
    size({ _id: "blue-size", variantId: "blue", size: "S" }),
  ];
  t.mock.method(ProductVariant, "find", () => ({ sort: () => ({ lean: async () => variants }) }));
  t.mock.method(ProductSize, "find", () => ({ sort: () => ({ lean: async () => sizes }) }));
  const [product] = await catalog.withCatalog([{ _id: productId }]);
  assert.deepEqual(product.variants.map((v) => v.sizes.map((s) => s.available)), [[true, false], [false]]);
  assert.equal(product.inStock, true);
  variants[0].salesPaused = true;
  const [paused] = await catalog.withCatalog([{ _id: productId }]);
  assert.equal(paused.inStock, false);
});

test("cart quotes reject both paused sizes and paused variants without changing quantities", async (t) => {
  const entry = size();
  t.mock.method(inventory, "resolveVariant", async () => entry);
  t.mock.method(Promotion, "find", async () => []);
  const cart = { items: [{ productId: { _id: productId }, quantity: 1, size: "M", variantId: sizeId }] };
  const quote = await checkout.buildQuote(cart);
  assert.equal(quote.items.length, 1);
  entry.salesPaused = true;
  await assert.rejects(checkout.buildQuote(cart), { statusCode: 409 });
  entry.salesPaused = false;
  entry.variantId.salesPaused = true;
  await assert.rejects(checkout.buildQuote(cart), { statusCode: 409 });
  assert.equal(entry.onHand, 10);
  assert.equal(entry.reserved, 2);
});

test("new reservations check both pause flags", async (t) => {
  let sizeFilter;
  let variantFilter;
  t.mock.method(ProductSize, "findOneAndUpdate", async (filter) => {
    sizeFilter = filter;
    return { variantId: colorId };
  });
  t.mock.method(ProductVariant, "findOne", (filter) => {
    variantFilter = filter;
    return { session: async () => null };
  });
  await assert.rejects(inventory.reserveStock([{ variantId: sizeId, quantity: 1 }], {}), { statusCode: 409 });
  assert.deepEqual(sizeFilter.salesPaused, { $ne: true });
  assert.deepEqual(variantFilter.salesPaused, { $ne: true });
});

test("previously reserved stock can still be committed after sales are paused", async (t) => {
  let filter;
  const entry = size({ salesPaused: true });
  t.mock.method(ProductSize, "findOneAndUpdate", async (query) => {
    filter = query;
    return entry;
  });
  const movement = t.mock.method(StockMovement, "create", async () => []);
  await inventory.commitStock([{ variantId: sizeId, quantity: 1 }], "order", {});
  assert.equal(filter.salesPaused, undefined);
  assert.equal(movement.mock.calls[0].arguments[0][0].delta, -1);
});

test("signed-in cart rejects additions exceeding remaining stock including existing quantity", async (t) => {
  const cart = { items: [{ productId, variantId: sizeId, size: "M", quantity: 8 }], save: t.mock.fn() };
  t.mock.method(cartService, "cart", async () => cart);
  t.mock.method(Product, "findById", async () => ({ _id: productId }));
  t.mock.method(inventory, "resolveVariant", async () => size());
  const result = await run(cartController.addItemToCart, {
    user: { id: "user" }, body: { productId, variantId: sizeId, size: "M", quantity: 1 },
  });
  assert.equal(result.code, 409);
  assert.equal(cart.items[0].quantity, 8);
  assert.equal(cart.save.mock.callCount(), 0);
});

test("guest merge skips paused and insufficient lines using the original guest ids", async (t) => {
  const pausedId = "507f1f77bcf86cd799439017";
  const cart = { items: [{ productId, size: "M", quantity: 7 }], save: t.mock.fn() };
  t.mock.method(cartService, "cart", async () => cart);
  t.mock.method(inventory, "resolveVariant", async ({ variantId }) => variantId === pausedId
    ? size({ _id: pausedId, size: "L", variantId: parent({ salesPaused: true }) })
    : size());
  const result = await run(cartController.mergeGuestCart, {
    user: { id: "user" },
    body: { items: [
      { productId, size: "L", variantId: pausedId, quantity: 1 },
      { productId, size: "M", quantity: 2 },
    ] },
  });
  assert.deepEqual(result.body, {
    added: 0, skipped: [`g-${productId}-L-${pausedId}`, `g-${productId}-M`],
  });
  assert.equal(cart.items[0].quantity, 7);
  assert.equal(cart.save.mock.callCount(), 0);
});

test("guest merge does not create an empty cart for unavailable lines", async (t) => {
  t.mock.method(cartService, "cart", async () => null);
  const addItem = t.mock.method(cartService, "addItem", async () => ({}));
  t.mock.method(inventory, "resolveVariant", async () => size({ salesPaused: true }));
  const result = await run(cartController.mergeGuestCart, {
    user: { id: "user" },
    body: { items: [{ productId, size: "M", variantId: sizeId, quantity: 1 }] },
  });
  assert.deepEqual(result.body, { added: 0, skipped: [`g-${productId}-M-${sizeId}`] });
  assert.equal(addItem.mock.callCount(), 0);
});

test("guest cart reports availability independently of checkout pricing", async (t) => {
  const entry = size();
  t.mock.method(Product, "find", () => ({ select: () => ({ lean: async () => [{ _id: productId }] }) }));
  t.mock.method(catalog, "withCatalog", async (products) => products);
  t.mock.method(inventory, "resolveVariant", async () => entry);
  t.mock.method(checkout, "buildQuote", async () => { throw new ApiError(400, "Order total must be at least INR 1"); });
  const req = { ip: "guest-stock-test", body: { items: [{ productId, size: "M", variantId: sizeId, quantity: 1 }] } };
  assert.equal((await run(cartController.guestCart, req)).body.cart.items[0].available, true);
  entry.salesPaused = true;
  assert.equal((await run(cartController.guestCart, req)).body.cart.items[0].available, false);
});

test("cart availability does not mutate items and the quote covers selected items", async (t) => {
  const items = [
    { _id: "first", productId: { _id: productId }, size: "M", variantId: sizeId, quantity: 1 },
    { _id: "second", productId: { _id: productId }, size: "L", variantId: "other", quantity: 1, selected: false },
  ];
  const cart = { items, toObject: () => ({ items }), save: t.mock.fn() };
  t.mock.method(cartService, "cart", async () => cart);
  t.mock.method(catalog, "withCatalog", async (products) => products);
  t.mock.method(inventory, "resolveVariant", async ({ variantId }) =>
    size({ salesPaused: variantId === "other" }));
  const quote = t.mock.method(checkout, "buildQuote", async () => {
    throw new ApiError(409, "This size is out of stock");
  });
  const result = await run(cartController.getCart, { user: { id: "user" } });
  assert.deepEqual(quote.mock.calls[0].arguments[0].items, [items[0]]);
  assert.deepEqual(result.body.cart.items.map((item) => item.available), [true, false]);
  assert.equal(result.body.quoteError, "This size is out of stock");
  assert.equal(cart.save.mock.callCount(), 0);
  assert.equal(items[1].selected, false);
});

test("guest cart retains legacy line identity and distinguishes stock from quantity", async (t) => {
  t.mock.method(Product, "find", () => ({ select: () => ({ lean: async () => [{ _id: productId }] }) }));
  t.mock.method(catalog, "withCatalog", async (products) => products);
  t.mock.method(inventory, "resolveVariant", async () => size({ onHand: 3, reserved: 2 }));
  t.mock.method(checkout, "buildQuote", async () => { throw new ApiError(409, "Not enough stock"); });
  const result = await run(cartController.guestCart, {
    ip: "guest-legacy-line-test", body: { items: [{ productId, size: "M", quantity: 2 }] },
  });
  assert.equal(result.body.cart.items[0]._id, `g-${productId}-M`);
  assert.equal(result.body.cart.items[0].available, false);
  assert.equal(result.body.cart.items[0].outOfStock, false);
  assert.equal(result.body.quoteError, "Not enough stock");
});

test("admin can pause and resume each level but cannot pass non-booleans", async (t) => {
  const color = { ...parent(), onHand: 10, reserved: 2, save: async () => {} };
  const entry = { ...size(), save: async () => {} };
  t.mock.method(ProductVariant, "findById", async () => color);
  t.mock.method(ProductSize, "findById", async () => entry);
  for (const [handler, document] of [[controller.updateVariant, color], [controller.updateSize, entry]]) {
    const req = (salesPaused) => ({ params: { id: sizeId }, body: { salesPaused } });
    assert.equal((await run(handler, req("true"))).error.statusCode, 400);
    assert.equal((await run(handler, req(true))).code, 200);
    assert.equal(document.salesPaused, true);
    assert.equal((await run(handler, req(false))).code, 200);
    assert.equal(document.salesPaused, false);
    assert.equal(document.onHand, 10);
    assert.equal(document.reserved, 2);
  }
});
