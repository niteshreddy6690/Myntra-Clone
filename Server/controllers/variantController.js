const catchAsync = require("../utils/catchAsync");
const ApiError = require("../utils/ApiError");
const Product = require("../models/Product");
const ProductVariant = require("../models/ProductVariant");
const StockMovement = require("../models/StockMovement");
const inventory = require("../services/inventoryServices");

const objectId = (value, label) => {
  if (typeof value !== "string" || !/^[a-f0-9]{24}$/i.test(value)) {
    throw new ApiError(400, `Invalid ${label}`);
  }
  return value;
};

const ADJUSTMENT_REASONS = ["initial", "restock", "correction", "damage", "return"];

// Only these fields may be set by clients; stock levels change through /stock only.
const editableFields = (body, { creating }) => {
  const allowed = creating
    ? ["productId", "sku", "color", "size", "mrpMinor", "sellingPriceMinor", "isActive"]
    : ["sku", "mrpMinor", "sellingPriceMinor", "isActive"];
  const unknown = Object.keys(body || {}).filter((key) => !allowed.includes(key));
  if (unknown.length) throw new ApiError(400, `Unsupported field: ${unknown[0]}`);
  return Object.fromEntries(Object.entries(body).filter(([, value]) => value !== undefined));
};

const listForProduct = catchAsync(async (req, res) => {
  const productId = objectId(req.params.productId, "product");
  const variants = await ProductVariant.find({ productId }).sort({ color: 1, size: 1 });
  res.status(200).json(variants);
});

const createVariant = catchAsync(async (req, res) => {
  const fields = editableFields(req.body, { creating: true });
  objectId(fields.productId, "product");
  const product = await Product.findById(fields.productId);
  if (!product) throw new ApiError(404, "Product not found");
  if (fields.color === undefined && product.color) fields.color = product.color;
  const variant = await ProductVariant.create(fields);
  res.status(201).json(variant);
});

const updateVariant = catchAsync(async (req, res) => {
  const id = objectId(req.params.id, "variant");
  const fields = editableFields(req.body, { creating: false });
  const variant = await ProductVariant.findById(id);
  if (!variant) throw new ApiError(404, "Variant not found");
  Object.assign(variant, fields);
  await variant.save();
  res.status(200).json(variant);
});

const adjustVariantStock = catchAsync(async (req, res) => {
  const id = objectId(req.params.id, "variant");
  const { delta, reason, note } = req.body || {};
  if (!ADJUSTMENT_REASONS.includes(reason)) {
    throw new ApiError(400, `Reason must be one of: ${ADJUSTMENT_REASONS.join(", ")}`);
  }
  if (note !== undefined && (typeof note !== "string" || note.length > 300)) {
    throw new ApiError(400, "Note must be text of at most 300 characters");
  }
  const variant = await inventory.adjustStock(id, delta, {
    reason, note, actor: req.user.id,
  });
  res.status(200).json(variant);
});

const listMovements = catchAsync(async (req, res) => {
  const id = objectId(req.params.id, "variant");
  const movements = await StockMovement.find({ variantId: id }).sort({ createdAt: -1 }).limit(100);
  res.status(200).json(movements);
});

module.exports = { listForProduct, createVariant, updateVariant, adjustVariantStock, listMovements };
