const catchAsync = require("../utils/catchAsync");
const ApiError = require("../utils/ApiError");
const Product = require("../models/Product");
const ProductVariant = require("../models/ProductVariant");
const ProductSize = require("../models/ProductSize");
const StockMovement = require("../models/StockMovement");
const inventory = require("../services/inventoryServices");

const objectId = (value, label) => {
  if (typeof value !== "string" || !/^[a-f0-9]{24}$/i.test(value)) {
    throw new ApiError(400, `Invalid ${label}`);
  }
  return value;
};

const fieldsOnly = (body, allowed) => {
  const unknown = Object.keys(body || {}).filter((key) => !allowed.includes(key));
  if (unknown.length) throw new ApiError(400, `Unsupported field: ${unknown[0]}`);
  return Object.fromEntries(Object.entries(body || {}).filter(([, value]) => value !== undefined));
};

const ADJUSTMENT_REASONS = ["initial", "restock", "correction", "damage", "return"];

const listForProduct = catchAsync(async (req, res) => {
  const productId = objectId(req.params.productId, "product");
  const [variants, sizes] = await Promise.all([
    ProductVariant.find({ productId }).sort({ color: 1 }).lean(),
    ProductSize.find({ productId }).sort({ size: 1 }).lean(),
  ]);
  const sizesByVariant = new Map();
  for (const size of sizes) {
    const key = String(size.variantId);
    sizesByVariant.set(key, [...(sizesByVariant.get(key) || []), size]);
  }
  res.status(200).json(variants.map((variant) => ({
    ...variant,
    sizes: sizesByVariant.get(String(variant._id)) || [],
  })));
});

const createVariant = catchAsync(async (req, res) => {
  const fields = fieldsOnly(req.body, ["productId", "color", "images"]);
  const productId = objectId(fields.productId, "product");
  const product = await Product.findById(productId);
  if (!product) throw new ApiError(404, "Product not found");
  if (typeof fields.color !== "string" || !fields.color.trim()) {
    throw new ApiError(400, "Color is required");
  }
  if (!Array.isArray(fields.images) || !fields.images.length ||
      fields.images.some((image) => !image || typeof image.url !== "string" || !/^https?:\/\//i.test(image.url))) {
    throw new ApiError(400, "Add at least one valid variant image");
  }
  const variant = await ProductVariant.create({
    productId,
    color: fields.color.trim().toLowerCase(),
    images: fields.images,
  });
  res.status(201).json(variant);
});

const updateVariant = catchAsync(async (req, res) => {
  const id = objectId(req.params.id, "variant");
  const fields = fieldsOnly(req.body, ["color", "images", "isActive", "salesPaused"]);
  if (fields.salesPaused !== undefined && typeof fields.salesPaused !== "boolean") {
    throw new ApiError(400, "salesPaused must be a boolean");
  }
  const variant = await ProductVariant.findById(id);
  if (!variant) throw new ApiError(404, "Color variant not found");
  if (fields.images !== undefined && (!Array.isArray(fields.images) ||
      fields.images.some((image) => !image || typeof image.url !== "string" || !/^https?:\/\//i.test(image.url)))) {
    throw new ApiError(400, "Images must contain valid URLs");
  }
  Object.assign(variant, fields);
  await variant.save();
  res.status(200).json(variant);
});

const createSize = catchAsync(async (req, res) => {
  const variantId = objectId(req.params.variantId, "color variant");
  const fields = fieldsOnly(req.body, [
    "size", "sku", "barcode", "fitDetails", "mrpMinor", "sellingPriceMinor", "isActive",
  ]);
  const variant = await ProductVariant.findById(variantId);
  if (!variant) throw new ApiError(404, "Color variant not found");
  const size = await ProductSize.create({
    ...fields,
    productId: variant.productId,
    variantId: variant._id,
  });
  res.status(201).json(size);
});

const updateSize = catchAsync(async (req, res) => {
  const id = objectId(req.params.id, "size entry");
  const fields = fieldsOnly(req.body, [
    "size", "sku", "barcode", "fitDetails", "mrpMinor", "sellingPriceMinor", "isActive", "salesPaused",
  ]);
  const size = await ProductSize.findById(id);
  if (!size) throw new ApiError(404, "Size entry not found");
  if (fields.salesPaused !== undefined && typeof fields.salesPaused !== "boolean") {
    throw new ApiError(400, "salesPaused must be a boolean");
  }
  if (typeof fields.barcode === "string" && !fields.barcode.trim()) fields.barcode = undefined;
  Object.assign(size, fields);
  await size.save();
  res.status(200).json(size);
});

const adjustVariantStock = catchAsync(async (req, res) => {
  const id = objectId(req.params.id, "size entry");
  const { delta, reason, note } = req.body || {};
  if (!ADJUSTMENT_REASONS.includes(reason)) {
    throw new ApiError(400, `Reason must be one of: ${ADJUSTMENT_REASONS.join(", ")}`);
  }
  if (note !== undefined && (typeof note !== "string" || note.length > 300)) {
    throw new ApiError(400, "Note must be text of at most 300 characters");
  }
  const size = await inventory.adjustStock(id, delta, {
    reason, note, actor: req.user.id,
  });
  res.status(200).json(size);
});

const listMovements = catchAsync(async (req, res) => {
  const id = objectId(req.params.id, "size entry");
  const movements = await StockMovement.find({ variantId: id }).sort({ createdAt: -1 }).limit(100);
  res.status(200).json(movements);
});

module.exports = {
  listForProduct,
  createVariant,
  updateVariant,
  createSize,
  updateSize,
  adjustVariantStock,
  listMovements,
};
