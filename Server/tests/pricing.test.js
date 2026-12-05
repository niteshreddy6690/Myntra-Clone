const { test, mock } = require("node:test");
const assert = require("node:assert/strict");
const Promotion = require("../models/Promotion");
const Coupon = require("../models/Coupon");
const CouponUsage = require("../models/CouponUsage");
const Category = require("../models/Category");
const pricing = require("../services/pricingServices");
const checkout = require("../services/checkoutServices");
const couponService = require("../services/couponServices");
const cartService = require("../services/cartServices");
const cartController = require("../controllers/cartController");
const discountController = require("../controllers/discountController");

const promotionFind = mock.method(Promotion, "find", async () => []);
const now = new Date("2026-06-05T06:30:00Z");
const day = 24 * 60 * 60 * 1000;
const window = { startsAt: new Date(now - day), endsAt: new Date(now.getTime() + day), status: "active" };
const P1 = "507f1f77bcf86cd7994391a1";
const P2 = "507f1f77bcf86cd7994391a2";
const CAT_PARENT = "507f1f77bcf86cd7994392a1";
const CAT_CHILD = "507f1f77bcf86cd7994392a2";

const promo = (overrides) => ({ _id: "607f1f77bcf86cd799439001", priority: 0, discountType: "percentage",
  value: 10, ...window, ...overrides });
const coupon = (overrides) => ({ _id: "707f1f77bcf86cd799439001", code: "SAVE10", discountType: "percentage",
  value: 10, minSubtotalMinor: 0, perUserLimit: 1, usedCount: 0, ...window, ...overrides });
const line = (productId, unitPriceMinor, quantity = 1, categoryChain = []) =>
  ({ productId, unitPriceMinor, quantity, categoryChain });

test("promotion windows include the start instant and exclude the end instant", () => {
  const terms = { status: "active", startsAt: now, endsAt: new Date(now.getTime() + 1000) };
  assert.equal(pricing.isLive(terms, now), true);
  assert.equal(pricing.isLive(terms, new Date(now.getTime() - 1)), false);
  assert.equal(pricing.isLive(terms, new Date(now.getTime() + 999)), true);
  assert.equal(pricing.isLive(terms, new Date(now.getTime() + 1000)), false);
  assert.equal(pricing.isLive({ ...terms, status: "disabled" }, now), false);
});

test("discounts floor to whole paise, respect caps and never exceed the price", () => {
  assert.equal(pricing.discountOn({ discountType: "percentage", value: 15 }, 99999), 14999);
  assert.equal(pricing.discountOn({ discountType: "percentage", value: 50, maxDiscountMinor: 20000 }, 100000), 20000);
  assert.equal(pricing.discountOn({ discountType: "fixed", value: 50000 }, 30000), 30000);
  assert.equal(pricing.discountOn({ discountType: "percentage", value: 100 }, 80000), 80000);
});

test("the best promotion wins by priority, then saving, then a stable tie-break", () => {
  const lines = [line(P1, 100000)];
  const small = promo({ _id: "a1", value: 10, priority: 5 });
  const big = promo({ _id: "a2", value: 40, priority: 1 });
  assert.equal(pricing.applyPromotions(lines, [big, small], now)[0].promotionId, "a1");
  const tieA = promo({ _id: "b1", value: 20 });
  const tieB = promo({ _id: "b2", value: 30 });
  assert.equal(pricing.applyPromotions(lines, [tieA, tieB], now)[0].unitDiscountMinor, 30000);
  const same1 = promo({ _id: "c2", value: 20 });
  const same2 = promo({ _id: "c1", value: 20 });
  assert.equal(pricing.applyPromotions(lines, [same1, same2], now)[0].promotionId, "c1");
});

test("promotions follow product and parent-category scopes, and ignore expired ones", () => {
  const lines = [line(P1, 100000, 1, [CAT_CHILD, CAT_PARENT]), line(P2, 50000)];
  const byCategory = promo({ categoryIds: [CAT_PARENT] });
  const byProduct = promo({ _id: "x", productIds: [P2], value: 50 });
  const expired = promo({ _id: "y", value: 90, endsAt: now });
  const result = pricing.applyPromotions(lines, [byCategory, byProduct, expired], now);
  assert.deepEqual(result.map((r) => r.unitDiscountMinor), [10000, 25000]);
});

test("coupon shares always add up to the discount and stay proportional", () => {
  assert.deepEqual(pricing.allocate(100, [1, 1, 1]), [34, 33, 33]);
  assert.deepEqual(pricing.allocate(1001, [300000, 0, 700000]), [300, 0, 701]);
  assert.deepEqual(pricing.allocate(0, [5, 5]), [0, 0]);
  for (const [total, weights] of [[7, [3, 5, 11]], [99999, [1, 2, 3, 4, 5]], [1, [9, 9]]]) {
    assert.equal(pricing.allocate(total, weights).reduce((a, b) => a + b, 0), total);
  }
});

test("coupons report a clear reason for every rejection", () => {
  const lines = [line(P1, 100000), line(P2, 50000)];
  const totals = [100000, 50000];
  const check = (overrides, options = {}) =>
    pricing.evaluateCoupon(coupon(overrides), lines, totals, { now, ...options });
  assert.match(check({ status: "disabled" }).message, /not valid/);
  assert.match(check({ startsAt: new Date(now.getTime() + 1) }).message, /not active yet/);
  assert.match(check({ endsAt: now }).message, /expired/);
  assert.match(check({ usageLimit: 5, usedCount: 5 }).message, /usage limit/);
  assert.match(check({}, { userUsageCount: 1 }).message, /already used/);
  assert.match(check({ productIds: ["607f1f77bcf86cd799439999"] }).message, /does not apply/);
  assert.match(check({ minSubtotalMinor: 200000 }).message, /₹500 more/);
  assert.match(check({ excludePromotedItems: true }, { promotedIndexes: [0, 1] }).message, /does not apply/);
  assert.equal(pricing.evaluateCoupon(null, lines, totals, { now }).ok, false);
});

test("coupons apply only to eligible items and never push the total below INR 1", () => {
  const lines = [line(P1, 100000), line(P2, 50000)];
  const scoped = pricing.evaluateCoupon(coupon({ productIds: [P2], value: 20 }), lines, [100000, 50000], { now });
  assert.equal(scoped.discountMinor, 10000);
  assert.deepEqual(scoped.shares, [0, 10000]);
  const capped = pricing.evaluateCoupon(coupon({ value: 50, maxDiscountMinor: 15000 }), lines, [100000, 50000], { now });
  assert.equal(capped.discountMinor, 15000);
  const huge = pricing.evaluateCoupon(coupon({ discountType: "fixed", value: 10000000 }), lines, [100000, 50000], { now });
  assert.equal(huge.discountMinor, 149900);
  const promotedExcluded = pricing.evaluateCoupon(coupon({ excludePromotedItems: true }), lines,
    [100000, 50000], { now, promotedIndexes: [0] });
  assert.deepEqual(promotedExcluded.shares, [0, 5000]);
});

const product = (overrides = {}) => ({ _id: P1, inStock: true, price: 1000, discountPercentage: 20,
  size: ["M"], categories: CAT_CHILD, ...overrides });
const cart = (items, couponCode) => ({ items, couponCode });

test("a full quote stacks product discount, sale and coupon in the documented order", async (t) => {
  promotionFind.mock.mockImplementation(async () => [promo({ value: 10, categoryIds: [CAT_PARENT] })]);
  t.after(() => promotionFind.mock.mockImplementation(async () => []));
  t.mock.method(Category, "find", async () => [
    { _id: CAT_CHILD, parentId: CAT_PARENT }, { _id: CAT_PARENT, parentId: null },
  ]);
  t.mock.method(Coupon, "findOne", async ({ code }) => (code === "SAVE10" ? coupon() : null));
  t.mock.method(CouponUsage, "findOne", async () => null);
  const quote = await checkout.buildQuote(cart([
    { productId: product(), size: "M", quantity: 2 },
    { productId: product({ _id: P2, price: 500, discountPercentage: 0, categories: undefined }), size: "M", quantity: 1 },
  ], "SAVE10"), { userId: "507f1f77bcf86cd799439011", now });
  // MRP 2500. Product discount: 1000->800 x2. Sale 10% on the category item: 800->720.
  // Subtotal 1440 + 500 = 1940. Coupon 10% = 194.
  assert.equal(quote.originalMinor, 250000);
  assert.equal(quote.promotionDiscountMinor, 16000);
  assert.equal(quote.couponDiscountMinor, 19400);
  assert.equal(quote.amountMinor, 174600);
  assert.equal(quote.items[0].payablePrice, 720);
  assert.equal(quote.items.reduce((sum, item) => sum + item.lineTotalMinor, 0), quote.amountMinor);
  assert.deepEqual(quote.coupon, { code: "SAVE10", applied: true, message: undefined, couponId: coupon()._id });
  const summary = checkout.priceSummary(quote);
  assert.deepEqual(summary, { actualTotal: 2500, totalMRP: 1746, discountedMRP: 560, couponDiscount: 194,
    coupon: quote.coupon });
});

test("an invalid coupon is reported in the bag but blocks checkout", async (t) => {
  t.mock.method(Coupon, "findOne", async () => coupon({ endsAt: now }));
  t.mock.method(CouponUsage, "findOne", async () => null);
  const items = [{ productId: product(), size: "M", quantity: 1 }];
  const soft = await checkout.buildQuote(cart(items, "SAVE10"), { now });
  assert.equal(soft.coupon.applied, false);
  assert.match(soft.coupon.message, /expired/);
  assert.equal(soft.couponDiscountMinor, 0);
  await assert.rejects(checkout.buildQuote(cart(items, "SAVE10"), { now, strictCoupon: true }),
    { statusCode: 409, message: /SAVE10: This coupon has expired\. Remove it/ });
});

const respond = () => {
  const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
  return res;
};

test("applying a coupon validates the code and saves it only when it applies", async (t) => {
  const saved = [];
  const userCart = { status: "active", items: [{ _id: "i1", productId: product(), size: "M", quantity: 1 }],
    save: async function () { saved.push(this.couponCode); return this; } };
  t.mock.method(cartService, "cart", async () => userCart);
  t.mock.method(CouponUsage, "findOne", async () => null);
  t.mock.method(Coupon, "findOne", async ({ code }) => (code === "SAVE10" ? coupon({ endsAt: new Date(Date.now() + day), startsAt: new Date(Date.now() - day) }) : null));

  let res = respond();
  await cartController.applyCoupon({ user: { id: "u-a" }, body: { code: "bad code!" } }, res);
  assert.equal(res.code, 400);
  res = respond();
  await cartController.applyCoupon({ user: { id: "u-a" }, body: { code: "NOPE1" } }, res);
  assert.equal(res.code, 400);
  assert.match(res.body.message, /not valid/);
  assert.equal(userCart.couponCode, "NOPE1");
  assert.deepEqual(saved, []);
  res = respond();
  await cartController.applyCoupon({ user: { id: "u-a" }, body: { code: " save10 " } }, res);
  assert.equal(res.code, 200);
  assert.deepEqual(saved, ["SAVE10"]);
  assert.equal(res.body.couponDiscount, 80);
  assert.equal(res.body.totalMRP, 720);
  assert.equal(res.body.lines[0].itemId, "i1");
});

test("coupons cannot be changed while the bag is locked for payment, and attempts are rate limited", async (t) => {
  t.mock.method(cartService, "cart", async () => ({ status: "checkout", items: [{}] }));
  let res = respond();
  await cartController.applyCoupon({ user: { id: "u-locked" }, body: { code: "SAVE10" } }, res);
  assert.equal(res.code, 409);
  res = respond();
  await cartController.removeCoupon({ user: { id: "u-locked" } }, res);
  assert.equal(res.code, 409);
  let last;
  for (let i = 0; i < 11; i += 1) {
    last = respond();
    await cartController.applyCoupon({ user: { id: "u-spam" }, body: { code: "TRY" + i } }, last);
  }
  assert.equal(last.code, 429);
});

test("the coupon claim refuses an exhausted coupon and a repeat customer", async (t) => {
  t.mock.method(Coupon, "findOneAndUpdate", async () => null);
  await assert.rejects(couponService.claimCoupon("c1", "u1", now, {}), { statusCode: 409, message: /no longer available/ });
  Coupon.findOneAndUpdate.mock.restore();
  t.mock.method(Coupon, "findOneAndUpdate", async () => ({ perUserLimit: 1 }));
  t.mock.method(CouponUsage, "findOneAndUpdate", async () => {
    throw Object.assign(new Error("dup"), { code: 11000 });
  });
  await assert.rejects(couponService.claimCoupon("c1", "u1", now, {}), { statusCode: 409, message: /already used/ });
});

test("releasing a coupon only undoes a claim once", async (t) => {
  const updates = t.mock.method(Coupon, "updateOne", async () => ({}));
  t.mock.method(CouponUsage, "updateOne", async () => ({}));
  const order = { couponId: "c1", user: "u1", couponStatus: "claimed" };
  await couponService.releaseCoupon(order, {});
  await couponService.releaseCoupon(order, {});
  assert.equal(order.couponStatus, "released");
  assert.equal(updates.mock.callCount(), 1);
  await couponService.releaseCoupon({ couponId: "c1", couponStatus: "redeemed" }, {});
  assert.equal(updates.mock.callCount(), 1);
});

const run = (handler, req) => new Promise((resolve) => {
  const res = { status(code) { this.code = code; return this; }, json(body) { resolve({ code: this.code, body }); return this; } };
  handler(req, res, (error) => resolve({ error }));
});

test("admin discount APIs reject unknown fields, usage tampering and code changes", async () => {
  for (const body of [{ usedCount: 0 }, { isAdmin: true }]) {
    const { error } = await run(discountController.coupon.create, { body });
    assert.equal(error.statusCode, 400);
  }
  const rename = await run(discountController.coupon.update, { params: { id: "707f1f77bcf86cd799439001" }, body: { code: "NEW" } });
  assert.equal(rename.error.statusCode, 400);
  const badIds = await run(discountController.promotion.create, { body: { productIds: ["x"] } });
  assert.equal(badIds.error.statusCode, 400);
});

test("discount schemas enforce windows, percentages and code format", async () => {
  const base = { discountType: "percentage", value: 10, startsAt: now, endsAt: new Date(now.getTime() + day) };
  await new Promotion({ name: "Summer", ...base }).validate();
  await assert.rejects(new Promotion({ name: "x", ...base, endsAt: now }).validate(), /after the start/);
  await assert.rejects(new Promotion({ name: "x", ...base, value: 101 }).validate(), /exceed 100/);
  await assert.rejects(new Coupon({ code: "bad code", ...base }).validate(), /letters or digits/);
  const ok = new Coupon({ code: "save10", ...base });
  await ok.validate();
  assert.equal(ok.code, "SAVE10");
  assert.equal(ok.usedCount, 0);
});

test("perUserLimit cannot be cleared and a missing limit still means one use", async (t) => {
  const cleared = await run(discountController.coupon.update,
    { params: { id: "707f1f77bcf86cd799439001" }, body: { perUserLimit: null } });
  assert.equal(cleared.error.statusCode, 400);
  t.mock.method(Coupon, "findOneAndUpdate", async () => ({ perUserLimit: undefined }));
  let filter;
  t.mock.method(CouponUsage, "findOneAndUpdate", async (f) => { filter = f; return {}; });
  await couponService.claimCoupon("c1", "u1", now, {});
  assert.deepEqual(filter.count, { $lt: 1 });
});

test("a bag locked for payment shows the saved checkout prices, not catalog prices", async (t) => {
  const Order = require("../models/Order");
  t.mock.method(cartService, "cart", async () => ({
    _id: "cart1", status: "checkout",
    items: [{ _id: "i1", productId: product(), size: "M", quantity: 2 }, { _id: "i2", productId: product(), quantity: 1 }],
  }));
  t.mock.method(Order, "findOne", async () => ({
    items: [
      { payablePrice: 720, purchasedQty: 2, lineTotalMinor: 134000, couponDiscountMinor: 10000 },
      { payablePrice: 500, purchasedQty: 1 },
    ],
    originalTotal: 2500, amountMinor: 184000, couponDiscountMinor: 10000, couponCode: "SAVE10",
  }));
  const res = respond();
  await cartController.getCart({ user: { id: "u1" } }, res);
  assert.equal(res.code, 200);
  assert.deepEqual(res.body.lines, [
    { itemId: "i1", price: 1440, unitPrice: 720 },
    { itemId: "i2", price: 500, unitPrice: 500 },
  ]);
  assert.equal(res.body.couponDiscount, 100);
});

test("unexpected cart errors return a generic message without internal details", async (t) => {
  t.mock.method(cartService, "cart", async () => {
    throw Object.assign(new Error("connection to db.internal failed"), { name: "MongoServerError", ns: "prod.carts" });
  });
  const res = respond();
  await cartController.getCart({ user: { id: "u1" } }, res);
  assert.equal(res.code, 500);
  assert.deepEqual(res.body, { message: "Something went wrong. Please try again" });
});
