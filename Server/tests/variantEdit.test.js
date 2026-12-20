const { test } = require("node:test");
const assert = require("node:assert/strict");
const ProductSize = require("../models/ProductSize");
const { updateSize } = require("../controllers/variantController");

test("clearing an optional barcode removes it instead of storing an empty unique value", async (t) => {
  const id = "507f1f77bcf86cd7994390a1";
  const size = ProductSize.hydrate({ _id: id, barcode: "123" });
  t.mock.method(ProductSize, "findById", async () => size);
  t.mock.method(size, "save", async () => size);
  const result = await new Promise((resolve) => {
    updateSize({ params: { id }, body: { barcode: "  " } }, {
      status(code) { this.code = code; return this; },
      json(body) { resolve({ code: this.code, body }); },
    }, (error) => resolve({ error }));
  });
  assert.equal(result.code, 200);
  assert.equal(result.body.barcode, undefined);
  assert.deepEqual(size.getChanges().$unset, { barcode: 1 });
});
