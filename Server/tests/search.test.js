const { test } = require("node:test");
const assert = require("node:assert/strict");
const search = require("../services/searchServices");

test("search text is matched literally, so special characters can't break the query", () => {
  const pattern = search.literal("a(b*[c");
  assert.equal(pattern.test("xa(b*[cx"), true);
  assert.equal(pattern.test("ab"), false);
  assert.equal(search.literal(".*").test("anything"), false);
});

test("query parameters are validated and bounded", () => {
  const ok = search.parseQuery("men-tshirts", {
    brand: "Roadster, HRX", colors: "black", price: "500 to 1000,2000 to 3000", discount: "30%",
    sort: "price_asc", gender: "Men", p: "2", limit: "500",
  });
  assert.deepEqual(ok.brands, ["Roadster", "HRX"]);
  assert.deepEqual(ok.prices, [{ min: 500, max: 1000 }, { min: 2000, max: 3000 }]);
  assert.equal(ok.discountMin, 30);
  assert.equal(ok.gender, "men");
  assert.equal(ok.page, 2);
  assert.equal(ok.limit, 60);
  const defaults = search.parseQuery("men", { p: "-3", limit: "abc" });
  assert.equal(defaults.page, 1);
  assert.equal(defaults.limit, 33);
  assert.equal(defaults.sort, "recommended");
  for (const query of [
    { sort: "$where" }, { gender: "robot" }, { price: "900 to 100" }, { price: "a to b" },
    { discount: "150" }, { rawQuery: "x".repeat(101) }, { rawQuery: ["a", "b"] }, { brand: { $ne: 1 } },
  ]) {
    assert.throws(() => search.parseQuery("men", query), { statusCode: 400 }, JSON.stringify(query));
  }
});

test("gender words are recognised in category slugs", () => {
  assert.deepEqual(search.splitGender("men-tshirts"), { gender: "men", rest: "tshirts" });
  assert.deepEqual(search.splitGender("women-ethnic-wear"), { gender: "women", rest: "ethnic wear" });
  assert.equal(search.splitGender("kurtas").gender, null);
});

test("browsing a category includes all of its sub-categories", () => {
  const categories = [
    { _id: "men" }, { _id: "topwear", parentId: "men" }, { _id: "tshirts", parentId: "topwear" },
    { _id: "women" }, { _id: "dresses", parentId: "women" },
  ];
  assert.deepEqual(search.withDescendants(["men"], categories).sort(), ["men", "topwear", "tshirts"]);
  assert.deepEqual(search.withDescendants(["dresses"], categories), ["dresses"]);
});

test("price ranges count every product, including the most expensive one", () => {
  const ranges = search.bucketPrices([{ _id: 100, count: 3 }, { _id: 1600, count: 2 }, { _id: null, count: 9 }]);
  assert.equal(ranges.reduce((sum, r) => sum + r.count, 0), 5);
  assert.equal(ranges[0].min, 100);
  assert.ok(ranges[ranges.length - 1].max >= 1600);
  assert.equal(ranges[0].numbers.length, ranges[0].count);
  assert.deepEqual(search.bucketPrices([{ _id: 799, count: 4 }]).map((r) => r.count), [4]);
  assert.deepEqual(search.bucketPrices([]), []);
});

test("combined filters never overwrite each other", () => {
  assert.deepEqual(search.combine({}, {}), {});
  assert.deepEqual(search.combine({ gender: "men" }, {}), { gender: "men" });
  const merged = search.combine({ $or: [{ brand: /a/ }] }, { $and: [{ $or: [{ mrp: { $gte: 1 } }] }] });
  assert.equal(merged.$and.length, 2);
});

const categories = [
  { _id: "men", name: "men", namepath: "men" },
  { _id: "women", name: "women", namepath: "women" },
  { _id: "topwear", name: "topwear", namepath: "men-topwear", parentId: "men" },
  { _id: "tshirts", name: "tshirts", namepath: "men-tshirts", parentId: "topwear" },
  { _id: "casual", name: "casual shirt", namepath: "men-casual-shirt", parentId: "topwear" },
  { _id: "formal", name: "formal shirt", namepath: "men-formal-shirt", parentId: "topwear" },
  { _id: "wtshirts", name: "tshirts", namepath: "women-tshirts", parentId: "women" },
  { _id: "trousers", name: "trousers", namepath: "men-trousers", parentId: "men" },
];
const brands = ["Roadster", "U.S. Polo Assn.", "Raymond"];

test("search understands gender, category and brand together", () => {
  const result = search.interpret("Men Trousers By Raymond", categories, brands);
  assert.equal(result.gender, "men");
  assert.deepEqual(result.brands, ["Raymond"]);
  assert.deepEqual(result.categories.map((c) => c._id), ["trousers"]);
  assert.deepEqual(result.words, []);
});

test("category names match singular, plural, hyphens and synonyms", () => {
  for (const text of ["tshirt", "T-Shirts", "tees", "t shirt"]) {
    assert.deepEqual(search.interpret(text, categories, brands).categories.map((c) => c._id).sort(),
      ["tshirts", "wtshirts"], text);
  }
  assert.equal(search.categoryKey("Trousers"), search.categoryKey("pants"));
});

test("a broad word covers every category it ends, with a plural label", () => {
  const result = search.interpret("men slim fit shirt", categories, brands);
  assert.deepEqual(result.categories.map((c) => c._id).sort(), ["casual", "formal"]);
  assert.equal(result.categoryLabel, "Shirts");
  assert.deepEqual(result.words, ["slim", "fit"]);
});

test("multi-word brands and leftover words are separated", () => {
  const result = search.interpret("us polo assn navy tshirts for women", categories, brands);
  assert.deepEqual(result.brands, ["U.S. Polo Assn."]);
  assert.equal(result.gender, "women");
  assert.deepEqual(result.words, ["navy"]);
  assert.equal(search.interpret("women", categories, brands).categories.length, 0);
});

test("breadcrumbs follow the category tree without repeating the gender", () => {
  const tshirts = categories.find((c) => c._id === "tshirts");
  const crumbs = search.breadcrumbsFor({ gender: "men", category: tshirts, brand: "Roadster" }, categories);
  assert.deepEqual(crumbs.map((c) => c.label), ["Home", "Men", "Topwear", "Tshirts", "Roadster Tshirts"]);
  assert.equal(crumbs[3].path, "/men-tshirts");
  assert.equal(crumbs[4].path, "/men-roadster-tshirts?rawQuery=Men%20Roadster%20Tshirts");
  const noGender = search.breadcrumbsFor({ category: tshirts }, categories);
  assert.deepEqual(noGender.map((c) => c.label), ["Home", "Men", "Topwear", "Tshirts"]);
});

test("the category filter only accepts valid ids", () => {
  assert.deepEqual(search.parseQuery("men", { category: "507f1f77bcf86cd799439011" }).categoryIds,
    ["507f1f77bcf86cd799439011"]);
  assert.throws(() => search.parseQuery("men", { category: "abc" }), { statusCode: 400 });
});

test("saved listing pages reject unknown fields and bad ids", async () => {
  const controller = require("../controllers/collectionController");
  const run = (handler, req) => new Promise((resolve) => {
    handler(req, { status() { return this; }, json: resolve }, (error) => resolve({ error }));
  });
  for (const body of [{ slug: "x", title: "X", isAdmin: true }, { slug: "x", title: "X", categoryIds: ["nope"] },
    { slug: "x", title: "X", brands: [5] }]) {
    const { error } = await run(controller.create, { body });
    assert.equal(error.statusCode, 400, JSON.stringify(body));
  }
  const Collection = require("../models/Collection");
  await assert.rejects(new Collection({ slug: "Men T-Shirts!", title: "x" }).validate(), /letters, numbers and hyphens/);
});
