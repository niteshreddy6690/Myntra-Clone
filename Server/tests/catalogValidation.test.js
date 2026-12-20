const test = require("node:test");
const assert = require("node:assert");
const { productSchema, productUpdateSchema, categorySchema, validate } = require("../validators/catalogSchemas");

const product = {
  brand: "Puma",
  name: "Printed Pure Cotton T-shirt",
  description: "Pure cotton everyday tee",
  gender: "men",
  categories: "64c69cd057f6d3b6503f3345",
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

test("product rules: category id and required fields", () => {
  assert.match(run(productSchema, { ...product, brand: "" }).error.message, /^brand:/);
  assert.match(run(productSchema, { ...product, name: "" }).error.message, /^name:/);
  assert.match(run(productSchema, { ...product, categories: "tshirts" }).error.message, /^categories:/);
});

test("product updates accept a subset of fields", () => {
  assert.strictEqual(run(productUpdateSchema, { name: "Updated tee" }).error, undefined);
  assert.ok(run(productUpdateSchema, { gender: "kids" }).error);
});

test("category needs a name and a URL-safe namepath; parent is optional", () => {
  assert.strictEqual(run(categorySchema, { name: "tshirts", namepath: "men-tshirts" }).error, undefined);
  assert.strictEqual(run(categorySchema, { name: "tshirts", namepath: "men-tshirts", parentId: "" }).error, undefined);
  assert.match(run(categorySchema, { name: "tshirts", namepath: "men tshirts!" }).error.message, /^namepath:/);
  assert.match(run(categorySchema, { namepath: "x" }).error.message, /^name:/);
});
