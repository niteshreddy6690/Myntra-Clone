const mongoose = require("mongoose");
const ProductVariant = require("../models/ProductVariant");
const StockMovement = require("../models/StockMovement");
const ApiError = require("../utils/ApiError");

// Variant inventory stays dormant until stock has been entered and verified.
const variantsEnforced = () => process.env.VARIANT_INVENTORY_ENFORCED === "true";

const isObjectId = (value) => typeof value === "string" && /^[a-f0-9]{24}$/i.test(value);

// Merge order or cart lines into one total per variant, in a stable order.
const linesFromItems = (items, quantityField = "purchasedQty") => {
  const totals = new Map();
  for (const item of items || []) {
    if (!item || !item.variantId) continue;
    const key = String(item.variantId);
    totals.set(key, (totals.get(key) || 0) + Number(item[quantityField]));
  }
  return [...totals].sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([variantId, quantity]) => ({ variantId, quantity }));
};

const available = (variant) => variant.onHand - variant.reserved;

// Returns null when the product has no variants (legacy product).
const resolveVariant = async ({ productId, variantId, size, color }) => {
  if (variantId !== undefined && variantId !== null) {
    if (!isObjectId(String(variantId))) throw new ApiError(400, "Invalid variant");
    const variant = await ProductVariant.findOne({ _id: variantId, productId });
    if (!variant || !variant.isActive) throw new ApiError(409, "This option is unavailable");
    return variant;
  }
  const total = await ProductVariant.countDocuments({ productId });
  if (total === 0) return null;
  if (typeof size !== "string" || !size.trim()) throw new ApiError(400, "Select a size");
  const candidates = await ProductVariant.find({
    productId, isActive: true, size: size.trim().toUpperCase(),
  });
  const matches = color
    ? candidates.filter((candidate) => !candidate.color || candidate.color === String(color).toLowerCase())
    : candidates;
  if (matches.length !== 1) throw new ApiError(409, "This size is unavailable");
  return matches[0];
};

const availableSizes = async (productId) => {
  const variants = await ProductVariant.find({ productId, isActive: true });
  return [...new Set(variants.filter((variant) => available(variant) > 0)
    .map((variant) => variant.size))];
};

// Atomically holds stock for a pending checkout. Run inside the checkout transaction.
const reserveStock = async (lines, session) => {
  for (const { variantId, quantity } of lines) {
    const held = await ProductVariant.findOneAndUpdate(
      {
        _id: variantId,
        isActive: true,
        $expr: { $gte: [{ $subtract: ["$onHand", "$reserved"] }, quantity] },
      },
      { $inc: { reserved: quantity } },
      { new: true, session }
    );
    if (!held) throw new ApiError(409, "An item in your bag just went out of stock");
  }
};

// Converts held stock into a sale. Called once, inside the order-completion transaction.
const commitStock = async (lines, orderId, session) => {
  for (const { variantId, quantity } of lines) {
    const before = await ProductVariant.findOneAndUpdate(
      { _id: variantId, onHand: { $gte: quantity }, reserved: { $gte: quantity } },
      { $inc: { onHand: -quantity, reserved: -quantity } },
      { session }
    );
    if (!before) throw new ApiError(500, "Stock reservation is inconsistent");
    await StockMovement.create([{
      variantId,
      delta: -quantity,
      onHandBefore: before.onHand,
      onHandAfter: before.onHand - quantity,
      reason: "sale",
      orderId,
    }], { session });
  }
};

// Returns held stock when a checkout is cancelled. Never blocks releasing the cart.
const releaseStock = async (lines, session) => {
  for (const { variantId, quantity } of lines) {
    const released = await ProductVariant.findOneAndUpdate(
      { _id: variantId, reserved: { $gte: quantity } },
      { $inc: { reserved: -quantity } },
      { session }
    );
    if (!released) console.error("Stock release found no matching reservation", String(variantId));
  }
};

// Puts units back on hand inside the caller's transaction (cancellations, returns).
const restockLines = async (lines, { reason, orderId, actor }, session) => {
  for (const { variantId, quantity } of lines) {
    const before = await ProductVariant.findOneAndUpdate(
      { _id: variantId },
      { $inc: { onHand: quantity } },
      { session }
    );
    if (!before) {
      // Abort the whole transaction rather than record units as restocked when they were not.
      throw new ApiError(409, "A product option in this order no longer exists. Restore it before continuing");
    }
    await StockMovement.create([{
      variantId, delta: quantity, onHandBefore: before.onHand, onHandAfter: before.onHand + quantity,
      reason, orderId, actor,
    }], { session });
  }
};

const adjustStock = async (variantId, delta, { reason, note, actor } = {}) => {
  if (!isObjectId(String(variantId))) throw new ApiError(400, "Invalid variant");
  if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 1000000) {
    throw new ApiError(400, "Adjustment must be a non-zero whole number");
  }
  const session = await mongoose.startSession();
  let updated;
  try {
    await session.withTransaction(async () => {
      // Never let on-hand drop below what is already promised to open checkouts.
      const before = await ProductVariant.findOneAndUpdate(
        { _id: variantId, $expr: { $gte: [{ $add: ["$onHand", delta] }, "$reserved"] } },
        { $inc: { onHand: delta } },
        { session }
      );
      if (!before) {
        const exists = await ProductVariant.exists({ _id: variantId }).session(session);
        throw exists
          ? new ApiError(409, "Stock cannot drop below the quantity held for open checkouts")
          : new ApiError(404, "Variant not found");
      }
      await StockMovement.create([{
        variantId,
        delta,
        onHandBefore: before.onHand,
        onHandAfter: before.onHand + delta,
        reason,
        note,
        actor,
      }], { session });
      updated = await ProductVariant.findById(variantId).session(session);
    });
  } finally {
    await session.endSession();
  }
  return updated;
};

module.exports = {
  variantsEnforced, linesFromItems, resolveVariant, availableSizes, available,
  reserveStock, commitStock, releaseStock, adjustStock, restockLines,
};
