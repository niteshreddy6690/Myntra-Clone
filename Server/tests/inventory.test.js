const { test, afterEach } = require("node:test");
const Promotion = require("../models/Promotion");
// Unit tests run without a database: no promotions are live unless a test says so.
require("node:test").mock.method(Promotion, "find", async () => []);
const assert = require("node:assert/strict");
const ProductVariant = require("../models/ProductVariant");
const Product = require("../models/Product");
const cartService = require("../services/cartServices");
const inventory = require("../services/inventoryServices");
const checkout = require("../services/checkoutServices");
const variantController = require("../controllers/variantController");
const cartController = require("../controllers/cartController");

const original = process.env.VARIANT_INVENTORY_ENFORCED;
afterEach(() => {
  if (original === undefined) delete process.env.VARIANT_INVENTORY_ENFORCED;
  else process.env.VARIANT_INVENTORY_ENFORCED = original;
});

const productId = "507f1f77bcf86cd799439014";
const variantM = "507f1f77bcf86cd7994390a1";
const variantL = "507f1f77bcf86cd7994390a2";

const product = (overrides = {}) => ({
  _id: productId, inStock: true, price: 1000, discountPercentage: 20,
  size: ["M", "L"], color: "blue", brand: "Brand", description: "Tee", ...overrides,
});
const variant = (id, size, overrides = {}) => ({
  _id: id, productId, sku: `SKU-${size}`, color: "blue", size,
  mrpMinor: 100000, sellingPriceMinor: 70000, onHand: 5, reserved: 1, isActive: true,
  ...overrides,
});
const cartWith = (...items) => ({ items });
const line = (overrides = {}) => ({ productId: product(), size: "M", quantity: 1, ...overrides });

test("linesFromItems merges quantities per variant and ignores legacy lines", () => {
  const lines = inventory.linesFromItems([
    { variantId: variantL, purchasedQty: 1 },
    { variantId: variantM, purchasedQty: 2 },
    { variantId: variantM, purchasedQty: 1 },
    { productId, purchasedQty: 4 },
  ]);
  assert.deepEqual(lines, [
    { variantId: variantM, quantity: 3 },
    { variantId: variantL, quantity: 1 },
  ]);
  assert.deepEqual(inventory.linesFromItems(undefined), []);
});

test("with enforcement off, quotes use legacy pricing and never touch variants", async (t) => {
  delete process.env.VARIANT_INVENTORY_ENFORCED;
  const find = t.mock.method(ProductVariant, "find", async () => {
    throw new Error("Variants must not be read while enforcement is off");
  });
  const quote = await checkout.buildQuote(cartWith(line({ quantity: 2 })));
  assert.equal(quote.amountMinor, 160000);
  assert.deepEqual(quote.reservations, []);
  assert.equal(find.mock.callCount(), 0);
});

test("with enforcement on, a variant's own price is charged and stock is reserved", async (t) => {
  process.env.VARIANT_INVENTORY_ENFORCED = "true";
  t.mock.method(ProductVariant, "find", async () => [variant(variantM, "M"), variant(variantL, "L")]);
  const quote = await checkout.buildQuote(cartWith(
    line({ variantId: variantM, quantity: 2 }),
    line({ size: "L" }),
  ));
  assert.equal(quote.amountMinor, 210000);
  assert.equal(quote.originalTotal, 3000);
  assert.deepEqual(quote.reservations, [
    { variantId: variantM, quantity: 2 },
    { variantId: variantL, quantity: 1 },
  ]);
  assert.equal(quote.items[0].sku, "SKU-M");
  assert.equal(quote.items[1].variantId, variantL);
});

test("products without variants keep legacy pricing while enforcement is on", async (t) => {
  process.env.VARIANT_INVENTORY_ENFORCED = "true";
  t.mock.method(ProductVariant, "find", async () => []);
  const quote = await checkout.buildQuote(cartWith(line()));
  assert.equal(quote.amountMinor, 80000);
  assert.equal(quote.items[0].variantId, undefined);
  assert.deepEqual(quote.reservations, []);
});

test("quotes reject out-of-stock, inactive, ambiguous and over-subscribed lines", async (t) => {
  process.env.VARIANT_INVENTORY_ENFORCED = "true";
  const stock = (overrides) => t.mock.method(ProductVariant, "find", async () =>
    [variant(variantM, "M", overrides)]);

  stock({ onHand: 1, reserved: 1 }); // nothing available
  await assert.rejects(checkout.buildQuote(cartWith(line())), { statusCode: 409 });
  ProductVariant.find.mock.restore();

  stock({ isActive: false });
  await assert.rejects(checkout.buildQuote(cartWith(line())), { statusCode: 409 });
  ProductVariant.find.mock.restore();

  // Same variant on two lines: each fits alone but not together.
  stock({ onHand: 3, reserved: 0 });
  await assert.rejects(checkout.buildQuote(cartWith(
    line({ quantity: 2 }), line({ variantId: variantM, quantity: 2 }),
  )), { statusCode: 409 });
  ProductVariant.find.mock.restore();

  // Two colors with the same size cannot be matched by size alone.
  t.mock.method(ProductVariant, "find", async () => [
    variant(variantM, "M"), variant("507f1f77bcf86cd7994390a3", "M", { color: "red", sku: "SKU-M-R" }),
  ]);
  await assert.rejects(checkout.buildQuote(cartWith(line())), { statusCode: 409 });
  ProductVariant.find.mock.restore();

  // A variant id that belongs to a different product is not honoured.
  t.mock.method(ProductVariant, "find", async () => [variant(variantM, "M")]);
  await assert.rejects(checkout.buildQuote(cartWith(line({ variantId: variantL }))),
    { statusCode: 409 });
});

test("add to cart resolves the size to a variant and records it", async (t) => {
  process.env.VARIANT_INVENTORY_ENFORCED = "true";
  t.mock.method(cartService, "cart", async () => null);
  t.mock.method(Product, "findById", async () => product());
  t.mock.method(ProductVariant, "countDocuments", async () => 2);
  t.mock.method(ProductVariant, "find", async () => [variant(variantM, "M")]);
  let payload;
  t.mock.method(cartService, "addItem", async (data) => {
    payload = data;
    return { save: async () => ({ saved: true }) };
  });
  const res = { status() { return this; }, json() { return this; } };
  await cartController.addItemToCart(
    { user: { id: "507f1f77bcf86cd799439011" }, body: { productId, size: "m", quantity: 2 } }, res);
  assert.equal(payload.items[0].variantId, variantM);
  assert.equal(payload.items[0].size, "M");
});

test("add to cart refuses a size without enough stock", async (t) => {
  process.env.VARIANT_INVENTORY_ENFORCED = "true";
  t.mock.method(cartService, "cart", async () => null);
  t.mock.method(Product, "findById", async () => product());
  t.mock.method(ProductVariant, "countDocuments", async () => 1);
  t.mock.method(ProductVariant, "find", async () => [variant(variantM, "M", { onHand: 1, reserved: 0 })]);
  const addItem = t.mock.method(cartService, "addItem", async () => {
    throw new Error("Must not create a cart for unavailable stock");
  });
  let status;
  let body;
  await cartController.addItemToCart(
    { user: { id: "507f1f77bcf86cd799439011" }, body: { productId, size: "M", quantity: 2 } },
    { status(value) { status = value; return this; }, json(value) { body = value; return this; } });
  assert.equal(status, 409);
  assert.match(body.message, /out of stock/);
  assert.equal(addItem.mock.callCount(), 0);
});

const run = (handler, req) => new Promise((resolve) => {
  const res = {
    status(code) { this.code = code; return this; },
    json(body) { resolve({ code: this.code, body }); return this; },
  };
  handler(req, res, (error) => resolve({ error }));
});

test("variant creation rejects stock and unknown fields", async () => {
  for (const field of ["onHand", "reserved", "isAdmin"]) {
    const { error } = await run(variantController.createVariant, {
      body: { productId, sku: "X", size: "M", mrpMinor: 100, sellingPriceMinor: 100, [field]: 5 },
    });
    assert.equal(error.statusCode, 400);
    assert.match(error.message, new RegExp(field));
  }
  const bad = await run(variantController.createVariant, { body: { productId: "nope" } });
  assert.equal(bad.error.statusCode, 400);
});

test("stock adjustments need a valid reason, whole-number delta and note", async (t) => {
  const adjust = t.mock.method(inventory, "adjustStock", async () => ({ onHand: 9 }));
  const req = (body) => ({ params: { id: variantM }, user: { id: "u1" }, body });
  assert.equal((await run(variantController.adjustVariantStock,
    req({ delta: 5, reason: "gift" }))).error.statusCode, 400);
  assert.equal((await run(variantController.adjustVariantStock,
    req({ delta: 5, reason: "restock", note: "x".repeat(301) }))).error.statusCode, 400);
  assert.equal(adjust.mock.callCount(), 0);
  const ok = await run(variantController.adjustVariantStock,
    req({ delta: 5, reason: "restock", note: "PO 123" }));
  assert.equal(ok.code, 200);
  assert.deepEqual(adjust.mock.calls[0].arguments, [variantM, 5, { reason: "restock", note: "PO 123", actor: "u1" }]);
});

test("adjustStock rejects zero, fractional and oversized deltas before touching the database", async () => {
  for (const delta of [0, 1.5, "3", NaN, 2000000]) {
    await assert.rejects(inventory.adjustStock(variantM, delta, { reason: "restock" }),
      { statusCode: 400 });
  }
  await assert.rejects(inventory.adjustStock("bad-id", 1, { reason: "restock" }),
    { statusCode: 400 });
});

test("variant schema enforces whole-paise prices and selling price at most MRP", async () => {
  const valid = new ProductVariant({ productId, sku: "a-1", size: "m", color: "Blue",
    mrpMinor: 1000, sellingPriceMinor: 800 });
  await valid.validate();
  assert.equal(valid.sku, "A-1");
  assert.equal(valid.size, "M");
  assert.equal(valid.color, "blue");
  assert.equal(valid.onHand, 0);
  for (const bad of [{ mrpMinor: 10.5 }, { sellingPriceMinor: 2000 }, { onHand: -1 }]) {
    const doc = new ProductVariant({ productId, sku: "B", size: "M", mrpMinor: 1000,
      sellingPriceMinor: 800, ...bad });
    await assert.rejects(doc.validate());
  }
});
