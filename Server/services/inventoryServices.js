const mongoose = require("mongoose");
const ProductVariant = require("../models/ProductVariant");
const ProductSize = require("../models/ProductSize");
const StockMovement = require("../models/StockMovement");
const ApiError = require("../utils/ApiError");

const isObjectId = (value) => typeof value === "string" && /^[a-f0-9]{24}$/i.test(value);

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

const available = (sizeEntry) =>
  sizeEntry.salesPaused || sizeEntry.variantId?.salesPaused
    ? 0
    : sizeEntry.onHand - sizeEntry.reserved;

const withColorVariant = async (sizeEntry) => {
  if (!sizeEntry) return null;
  const colorVariant = sizeEntry.variantId && sizeEntry.variantId.color
    ? sizeEntry.variantId
    : await ProductVariant.findById(sizeEntry.variantId);
  if (!colorVariant || !colorVariant.isActive) {
    throw new ApiError(409, "This option is unavailable");
  }
  if (typeof sizeEntry.variantId === "object" && sizeEntry.variantId !== null) {
    sizeEntry.variantId = colorVariant;
  }
  return sizeEntry;
};

const resolveVariant = async ({ productId, variantId, size, color }) => {
  if (variantId !== undefined && variantId !== null) {
    if (!isObjectId(String(variantId))) throw new ApiError(400, "Invalid size entry");
    const entry = await ProductSize.findOne({ _id: variantId, productId, isActive: true })
      .populate("variantId");
    if (!entry || !entry.variantId || !entry.variantId.isActive) {
      throw new ApiError(409, "This size is unavailable");
    }
    if (size && entry.size !== String(size).trim().toUpperCase()) {
      throw new ApiError(400, "Selected size does not match the size entry");
    }
    return entry;
  }
  if (typeof size !== "string" || !size.trim()) throw new ApiError(400, "Select a size");
  const entries = await ProductSize.find({
    productId,
    isActive: true,
    size: size.trim().toUpperCase(),
  }).populate("variantId");
  const matches = entries.filter((entry) => entry.variantId && entry.variantId.isActive &&
    (!color || entry.variantId.color === String(color).trim().toLowerCase()));
  if (matches.length !== 1) throw new ApiError(409, "This size is unavailable");
  return matches[0];
};

const availableSizes = async (productId) => {
  const entries = await ProductSize.find({ productId, isActive: true }).populate({
    path: "variantId",
    match: { isActive: true },
  });
  return [...new Set(entries.filter((entry) => entry.variantId && available(entry) > 0)
    .map((entry) => entry.size))];
};

const reserveStock = async (lines, session) => {
  for (const { variantId, quantity } of lines) {
    const held = await ProductSize.findOneAndUpdate(
      {
        _id: variantId,
        isActive: true,
        salesPaused: { $ne: true },
        $expr: { $gte: [{ $subtract: ["$onHand", "$reserved"] }, quantity] },
      },
      { $inc: { reserved: quantity } },
      { new: true, session }
    );
    if (!held) throw new ApiError(409, "An item in your bag just went out of stock");
    const parent = await ProductVariant.findOne({
      _id: held.variantId,
      isActive: true,
      salesPaused: { $ne: true },
    }).session(session);
    if (!parent) throw new ApiError(409, "An item in your bag is unavailable");
  }
};

const commitStock = async (lines, orderId, session) => {
  for (const { variantId, quantity } of lines) {
    const before = await ProductSize.findOneAndUpdate(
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

const releaseStock = async (lines, session) => {
  for (const { variantId, quantity } of lines) {
    const released = await ProductSize.findOneAndUpdate(
      { _id: variantId, reserved: { $gte: quantity } },
      { $inc: { reserved: -quantity } },
      { session }
    );
    if (!released) console.error("Stock release found no matching reservation", String(variantId));
  }
};

const restockLines = async (lines, { reason, orderId, actor }, session) => {
  for (const { variantId, quantity } of lines) {
    const before = await ProductSize.findOneAndUpdate(
      { _id: variantId },
      { $inc: { onHand: quantity } },
      { session }
    );
    if (!before) {
      throw new ApiError(409, "A size in this order no longer exists. Restore it before continuing");
    }
    await StockMovement.create([{
      variantId,
      delta: quantity,
      onHandBefore: before.onHand,
      onHandAfter: before.onHand + quantity,
      reason,
      orderId,
      actor,
    }], { session });
  }
};

const adjustStock = async (variantId, delta, { reason, note, actor } = {}) => {
  if (!isObjectId(String(variantId))) throw new ApiError(400, "Invalid size entry");
  if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 1000000) {
    throw new ApiError(400, "Adjustment must be a non-zero whole number");
  }
  const session = await mongoose.startSession();
  let updated;
  try {
    await session.withTransaction(async () => {
      const before = await ProductSize.findOneAndUpdate(
        { _id: variantId, $expr: { $gte: [{ $add: ["$onHand", delta] }, "$reserved"] } },
        { $inc: { onHand: delta } },
        { session }
      );
      if (!before) {
        const exists = await ProductSize.exists({ _id: variantId }).session(session);
        throw exists
          ? new ApiError(409, "Stock cannot drop below the quantity held for open checkouts")
          : new ApiError(404, "Size entry not found");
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
      updated = await ProductSize.findById(variantId).populate("variantId").session(session);
    });
  } finally {
    await session.endSession();
  }
  return updated;
};

module.exports = {
  linesFromItems,
  resolveVariant,
  availableSizes,
  available,
  withColorVariant,
  reserveStock,
  commitStock,
  releaseStock,
  adjustStock,
  restockLines,
};
