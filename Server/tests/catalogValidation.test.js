const test = require("node:test");
const assert = require("node:assert");
const { productSchema, productUpdateSchema, categorySchema, validate } = require("../validators/catalogSchemas");

const product = {
  brand: "Puma", description: "Printed Pure Cotton T-shirt", gender: "men",
  categories: "64c69cd057f6d3b6503f3345", size: ["M", "L"], price: 1999, discountPercentage: 40,
  mrp: 1199, color: "black", images: [{ url: "https://example.com/a.jpg", name: "a.jpg" }], inStock: true,
};

const run = (schema, body) => {
  const req = { body };
  let error;
  validate(schema)(req, {}, (err) => { error = err; });
  return { req, error };
};

test("a complete product passes and unknown fields are rejected", () => {
  assert.strictEqual(run(productSchema, product).error, undefined);
  const { error } = run(productSchema, { ...product, isAdmin: true });
  assert.strictEqual(error.statusCode, 400);
});

test("product rules: images, sizes, discount cap and category id", () => {
  assert.match(run(productSchema, { ...product, images: [] }).error.message, /^images:/);
  assert.match(run(productSchema, { ...product, size: [] }).error.message, /^size:/);
  assert.match(run(productSchema, { ...product, discountPercentage: 95 }).error.message, /^discountPercentage:/);
  assert.match(run(productSchema, { ...product, categories: "tshirts" }).error.message, /^categories:/);
});

test("product updates accept a subset of fields", () => {
  assert.strictEqual(run(productUpdateSchema, { inStock: false }).error, undefined);
  assert.ok(run(productUpdateSchema, { price: -5 }).error);
});

test("category needs a name and a URL-safe namepath; parent is optional", () => {
  assert.strictEqual(run(categorySchema, { name: "tshirts", namepath: "men-tshirts" }).error, undefined);
  assert.strictEqual(run(categorySchema, { name: "tshirts", namepath: "men-tshirts", parentId: "" }).error, undefined);
  assert.match(run(categorySchema, { name: "tshirts", namepath: "men tshirts!" }).error.message, /^namepath:/);
  assert.match(run(categorySchema, { namepath: "x" }).error.message, /^name:/);
});
