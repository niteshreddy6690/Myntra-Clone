require("dotenv").config();
const mongoose = require("mongoose");
mongoose.set("strictQuery", false);
const Product = require("../models/Product");
const ProductVariant = require("../models/ProductVariant");
const ProductSize = require("../models/ProductSize");

const apply = process.argv.includes("--apply");
const cleanup = process.argv.includes("--cleanup-legacy");
const legacyProducts = () => mongoose.connection.collection("products");
const legacyVariants = () => mongoose.connection.collection("productvariants");
const rawSizeEntries = () => mongoose.connection.collection("productsizes");
const rawColorVariants = () => mongoose.connection.collection("colorvariants");

const text = (value) => String(value || "").trim();
const normalizedColor = (value) => text(value).toLowerCase() || "default";
const normalizedSize = (value) => text(value).toUpperCase();
const validImages = (images) => (Array.isArray(images) ? images : [])
  .map((image) => typeof image === "string" ? { url: image } : image)
  .filter((image) => image && typeof image.url === "string" && image.url.length);

const legacyPrice = (product) => {
  const price = Number(product.price);
  const statedMrp = Number(product.mrp);
  if (!Number.isFinite(price) || price <= 0) return null;

  const hasStatedMrp = Number.isFinite(statedMrp) && statedMrp >= price && statedMrp > price;
  const mrp = hasStatedMrp ? statedMrp : price;
  const discount = Number(product.discountPercentage);
  const validDiscount = Number.isFinite(discount) && discount >= 0 && discount <= 100;
  const selling = hasStatedMrp
    ? price
    : Math.trunc(price - price * (validDiscount ? discount : 0) / 100);
  const sellingPriceMinor = Math.round(selling * 100);
  return { mrpMinor: Math.round(mrp * 100), sellingPriceMinor };
};

const fallbackSku = (productId, color, size) =>
  `P${String(productId).slice(-8).toUpperCase()}-${color.replace(/[^a-z0-9]/gi, "").slice(0, 5).toUpperCase() || "DEF"}-${size}`;

const variantKey = (productId, color) => `${productId}:${normalizedColor(color)}`;

const sourceEntries = (product, legacyRows) => {
  const entries = [];
  if (legacyRows.length) {
    legacyRows.forEach((row) => entries.push({
      _id: row._id,
      productId: product._id,
      color: normalizedColor(row.color),
      size: normalizedSize(row.size),
      sku: text(row.sku).toUpperCase() || fallbackSku(product._id, normalizedColor(row.color), normalizedSize(row.size)),
      mrpMinor: row.mrpMinor,
      sellingPriceMinor: row.sellingPriceMinor,
      onHand: Number.isInteger(row.onHand) ? row.onHand : 0,
      reserved: Number.isInteger(row.reserved) ? row.reserved : 0,
      isActive: row.isActive !== false,
    }));
    return entries;
  }

  const price = legacyPrice(product);
  const sizes = [...new Set((Array.isArray(product.size) ? product.size : [])
    .map(normalizedSize).filter(Boolean))];
  if (!price || !sizes.length) return entries;
  const color = normalizedColor(product.color);
  sizes.forEach((size) => entries.push({
    productId: product._id,
    color,
    size,
    sku: fallbackSku(product._id, color, size),
    ...price,
    onHand: 0,
    reserved: 0,
    isActive: true,
  }));
  return entries;
};

const validEntry = async (entry) => {
  const variant = await ProductVariant.findOne({
    productId: entry.productId,
    color: entry.color,
  }).lean();
  const colorVariant = variant || new ProductVariant({
    productId: entry.productId,
    color: entry.color,
    images: [],
  });
  const size = new ProductSize({
    ...(entry._id ? { _id: entry._id } : {}),
    productId: entry.productId,
    variantId: colorVariant._id,
    size: entry.size,
    sku: entry.sku,
    mrpMinor: entry.mrpMinor,
    sellingPriceMinor: entry.sellingPriceMinor,
    onHand: entry.onHand,
    reserved: entry.reserved,
    isActive: entry.isActive,
  });
  await size.validate();
};

const ensureVariant = async (product, color) => {
  const productId = product._id;
  const imageColor = normalizedColor(product.color);
  const images = color === imageColor ? validImages(product.images) : [];
  const existing = await ProductVariant.findOne({ productId, color });
  if (existing) return existing;
  if (!apply) return new ProductVariant({ productId, color, images });
  return ProductVariant.findOneAndUpdate(
    { productId, color },
    { $setOnInsert: { productId, color, images, isActive: true } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
};

const countMigrated = async (entry) => ProductSize.exists({
  _id: entry._id,
  productId: entry.productId,
  size: entry.size,
});

const backfillCartLines = async (summary) => {
  if (!apply) return;
  const carts = mongoose.connection.collection("carts");
  const products = legacyProducts();
  for await (const cart of carts.find({ "items.0": { $exists: true } })) {
    let changed = false;
    for (const item of cart.items || []) {
      if (item.variantId && await rawSizeEntries().findOne({ _id: item.variantId })) continue;
      if (!item.productId || !item.size) continue;
      const product = await products.findOne({ _id: item.productId });
      if (!product) continue;
      const size = normalizedSize(item.size);
      let entry;
      if (product.color) {
        const parent = await rawColorVariants().findOne({
          productId: product._id,
          color: normalizedColor(product.color),
        });
        if (parent) {
          entry = await rawSizeEntries().findOne({
            productId: product._id,
            variantId: parent._id,
            size,
          });
        }
      }
      if (!entry) {
        const candidates = await rawSizeEntries().find({ productId: product._id, size }).limit(2).toArray();
        if (candidates.length === 1) [entry] = candidates;
      }
      if (!entry) {
        summary.problems.push(`Cart ${cart._id}: could not map ${product._id} size ${size}`);
        continue;
      }
      item.variantId = entry._id;
      item.size = entry.size;
      changed = true;
      summary.cartLinesBackfilled += 1;
    }
    if (apply && changed) {
      await carts.updateOne({ _id: cart._id }, { $set: { items: cart.items } });
    }
  }
};

const backfillOrderSnapshots = async (summary) => {
  if (!apply) return;
  const orders = mongoose.connection.collection("orders");
  const products = legacyProducts();
  for await (const order of orders.find({ "items.0": { $exists: true } })) {
    let changed = false;
    for (const item of order.items || []) {
      const product = item.productId ? await products.findOne({ _id: item.productId }) : null;
      let entry = item.variantId ? await rawSizeEntries().findOne({ _id: item.variantId }) : null;
      if (!entry && product && item.selectedSize) {
        const candidates = await rawSizeEntries().find({
          productId: product._id,
          size: normalizedSize(item.selectedSize),
        }).limit(2).toArray();
        if (candidates.length === 1) entry = candidates[0];
      }
      const parent = entry ? await rawColorVariants().findOne({ _id: entry.variantId }) : null;
      const image = parent?.images?.[0]?.url ||
        validImages(product?.images)[0]?.url;
      const fields = {
        ...(entry ? { variantId: entry._id, selectedSize: entry.size, sku: entry.sku } : {}),
        ...(parent ? { color: parent.color } : {}),
        ...(image && !item.image ? { image } : {}),
        ...(product?.brand && !item.brand ? { brand: product.brand } : {}),
        ...((product?.name || product?.description) && !item.description
          ? { description: product.name || product.description } : {}),
      };
      if (Object.keys(fields).length) {
        Object.assign(item, fields);
        changed = true;
        summary.orderLinesBackfilled += 1;
      }
    }
    if (apply && changed) {
      await orders.updateOne({ _id: order._id }, { $set: { items: order.items } });
    }
  }
};

const main = async () => {
  if (cleanup && !apply) {
    throw new Error("--cleanup-legacy requires --apply");
  }
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required");
  }

  await mongoose.connect(process.env.DATABASE_URL, { serverSelectionTimeoutMS: 20000 });
  const summary = {
    mode: cleanup ? "APPLY_AND_CLEANUP" : apply ? "APPLY" : "DRY_RUN",
    products: 0,
    entriesPlanned: 0,
    entriesCreated: 0,
    cartLinesBackfilled: 0,
    orderLinesBackfilled: 0,
    skipped: 0,
    problems: [],
  };
  try {
    const rawProducts = legacyProducts();
    const rawVariants = legacyVariants();
    const variantsByProduct = new Map();
    for await (const row of rawVariants.find({}).sort({ productId: 1, color: 1, size: 1 })) {
      const key = String(row.productId);
      variantsByProduct.set(key, [...(variantsByProduct.get(key) || []), row]);
    }

    if (apply) {
      await Promise.all([ProductVariant.init(), ProductSize.init()]);
    }
    const skuOwners = new Map();
    for await (const product of rawProducts.find({})) {
      summary.products += 1;
      if (apply && !product.name) {
        await rawProducts.updateOne(
          { _id: product._id },
          { $set: { name: text(product.description) || text(product.brand) } }
        );
      }
      const legacyRows = variantsByProduct.get(String(product._id)) || [];
      const entries = sourceEntries(product, legacyRows);
      if (!entries.length) {
        summary.skipped += 1;
        summary.problems.push(`${product._id}: no valid sizes or price data`);
        continue;
      }

      for (const entry of entries) {
        const owner = skuOwners.get(entry.sku);
        if (owner && owner !== String(entry._id || `${entry.productId}:${entry.color}:${entry.size}`)) {
          summary.problems.push(`${product._id}: duplicate SKU ${entry.sku}`);
          continue;
        }
        skuOwners.set(entry.sku, String(entry._id || `${entry.productId}:${entry.color}:${entry.size}`));
        try {
          const colorVariant = await ensureVariant(product, entry.color);
          entry.variantId = colorVariant._id;
          await validEntry(entry);
          summary.entriesPlanned += 1;
          if (!apply) continue;

          const sizeId = entry._id || new mongoose.Types.ObjectId();
          const result = await ProductSize.updateOne(
            entry._id
              ? { _id: sizeId }
              : { productId: entry.productId, variantId: entry.variantId, size: entry.size },
            { $setOnInsert: {
              _id: sizeId,
              productId: entry.productId,
              variantId: entry.variantId,
              size: entry.size,
              sku: entry.sku,
              mrpMinor: entry.mrpMinor,
              sellingPriceMinor: entry.sellingPriceMinor,
              onHand: entry.onHand,
              reserved: entry.reserved,
              isActive: entry.isActive,
            } },
            { upsert: true }
          );
          if (result.upsertedCount) summary.entriesCreated += 1;
        } catch (error) {
          summary.problems.push(`${product._id}/${entry.color}/${entry.size}: ${error.message}`);
        }
      }
    }

    if (!summary.problems.length) {
      await backfillCartLines(summary);
      await backfillOrderSnapshots(summary);
    }

    if (summary.problems.length) {
      summary.skipped += summary.problems.length;
      if (cleanup) throw new Error("Cleanup blocked because migration validation reported problems");
    }

    if (cleanup) {
      const missing = [];
      for (const [productId, rows] of variantsByProduct) {
        for (const row of rows) {
          if (!(await countMigrated({ ...row, productId: row.productId }))) {
            missing.push(`${productId}/${row.color}/${row.size}`);
          }
        }
      }
      for await (const product of rawProducts.find({})) {
        if (variantsByProduct.has(String(product._id))) continue;
        const expected = sourceEntries(product, []);
        for (const entry of expected) {
          if (!(await ProductSize.exists({
            productId: entry.productId,
            size: entry.size,
            sku: entry.sku,
          }))) {
            missing.push(`${product._id}/${entry.color}/${entry.size}`);
          }
        }
      }
      if (missing.length) {
        throw new Error(`Cleanup blocked: ${missing.length} legacy entries are missing in ProductSize`);
      }
      await rawProducts.updateMany({}, {
        $unset: {
          color: 1,
          images: 1,
          size: 1,
          price: 1,
          mrp: 1,
          discountPercentage: 1,
          inStock: 1,
        },
      });
      if (await mongoose.connection.db.listCollections({ name: "productvariants" }).hasNext()) {
        await rawVariants.drop();
      }
    }
  } finally {
    await mongoose.disconnect();
  }
  console.log(JSON.stringify(summary, null, 2));
};

main().catch((error) => {
  console.error("Catalog migration failed:", error.message);
  process.exitCode = 1;
});
