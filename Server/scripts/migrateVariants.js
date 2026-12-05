/* Creates one ProductVariant per product size, with ZERO stock.
 * Dry run by default; pass --apply to write. Safe to re-run: existing variants
 * are never modified. Usage: npm run migrate:variants [-- --apply] */
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
const mongoose = require("mongoose");
const Product = require("../models/Product");
const ProductVariant = require("../models/ProductVariant");

const apply = process.argv.includes("--apply");
const BATCH = 500;

const clean = (value) => String(value || "").trim();
const skuPart = (value, fallback) =>
  clean(value).replace(/[^a-z0-9]/gi, "").toUpperCase().slice(0, 8) || fallback;

const variantsFor = (product) => {
  const problems = [];
  const sizes = [...new Set((Array.isArray(product.size) ? product.size : [])
    .map((size) => clean(size).toUpperCase()).filter(Boolean))];
  if (!sizes.length) problems.push("no sizes");
  const price = product.price;
  const discount = product.discountPercentage === undefined ? 0 : product.discountPercentage;
  if (!Number.isFinite(price) || price <= 0) problems.push("invalid price");
  if (!Number.isFinite(discount) || discount < 0 || discount > 100) problems.push("invalid discount");
  if (problems.length) return { problems, variants: [] };

  const mrpMinor = Math.round(price * 100);
  // Same whole-rupee rule the checkout uses for legacy products.
  const sellingPriceMinor = Math.trunc(price - price * (discount / 100)) * 100;
  const color = clean(product.color).toLowerCase();
  const idPart = String(product._id).slice(-10).toUpperCase();
  return {
    problems,
    variants: sizes.map((size) => ({
      productId: product._id,
      color,
      size,
      sku: `P${idPart}-${skuPart(color, "NA")}-${skuPart(size, "NA")}`,
      mrpMinor,
      sellingPriceMinor,
    })),
  };
};

(async () => {
  await mongoose.connect(process.env.DATABASE_URL, { serverSelectionTimeoutMS: 20000 });
  const summary = { products: 0, skipped: 0, variantsPlanned: 0, alreadyExist: 0, created: 0 };
  const skippedReasons = {};
  try {
    if (apply) await ProductVariant.init();
    let batch = [];
    const flush = async () => {
      if (!batch.length) return;
      const result = await ProductVariant.bulkWrite(batch.map((variant) => ({
        updateOne: {
          filter: { productId: variant.productId, color: variant.color, size: variant.size },
          update: { $setOnInsert: { ...variant, onHand: 0, reserved: 0, isActive: true } },
          upsert: true,
        },
      })), { ordered: false });
      summary.created += result.upsertedCount;
      batch = [];
    };

    const existing = new Set(
      (await ProductVariant.find({}, { productId: 1, color: 1, size: 1 }).lean())
        .map((v) => `${v.productId}|${v.color}|${v.size}`)
    );
    for await (const product of Product.find({}).lean().cursor()) {
      summary.products += 1;
      const { problems, variants } = variantsFor(product);
      if (problems.length) {
        summary.skipped += 1;
        const reason = problems.join(", ");
        skippedReasons[reason] = (skippedReasons[reason] || 0) + 1;
        continue;
      }
      for (const variant of variants) {
        if (existing.has(`${variant.productId}|${variant.color}|${variant.size}`)) {
          summary.alreadyExist += 1;
          continue;
        }
        summary.variantsPlanned += 1;
        if (apply) {
          batch.push(variant);
          if (batch.length >= BATCH) await flush();
        }
      }
    }
    if (apply) await flush();
  } finally {
    await mongoose.disconnect();
  }
  console.log(JSON.stringify({ mode: apply ? "APPLY" : "DRY RUN", ...summary, skippedReasons }, null, 2));
  if (!apply) console.log("\nNo data was written. Re-run with --apply to create the variants (zero stock).");
})().catch((err) => {
  console.error("Migration failed:", err.name, err.message);
  process.exitCode = 1;
});
