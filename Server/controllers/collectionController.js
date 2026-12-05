const mongoose = require("mongoose");
const catchAsync = require("../utils/catchAsync");
const ApiError = require("../utils/ApiError");
const Collection = require("../models/Collection");

const FIELDS = ["slug", "title", "gender", "categoryIds", "brands", "isActive"];

const fieldsFrom = (body) => {
  const unknown = Object.keys(body || {}).filter((key) => !FIELDS.includes(key));
  if (unknown.length) throw new ApiError(400, `Unsupported field: ${unknown[0]}`);
  const fields = { ...body };
  if (fields.categoryIds !== undefined &&
      (!Array.isArray(fields.categoryIds) || !fields.categoryIds.every((id) => mongoose.isValidObjectId(id)))) {
    throw new ApiError(400, "categoryIds must be a list of category ids");
  }
  if (fields.brands !== undefined &&
      (!Array.isArray(fields.brands) || !fields.brands.every((b) => typeof b === "string" && b.trim()))) {
    throw new ApiError(400, "brands must be a list of brand names");
  }
  // An empty gender clears it.
  if (fields.gender === "" || fields.gender === null) fields.gender = undefined;
  return fields;
};

const list = catchAsync(async (req, res) => {
  res.status(200).json(await Collection.find({}).sort({ slug: 1 }).limit(500));
});

const create = catchAsync(async (req, res) => {
  res.status(201).json(await Collection.create(fieldsFrom(req.body)));
});

const update = catchAsync(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new ApiError(400, "Invalid id");
  const collection = await Collection.findById(req.params.id);
  if (!collection) throw new ApiError(404, "Listing page not found");
  for (const [key, value] of Object.entries(fieldsFrom(req.body))) collection.set(key, value);
  await collection.save();
  res.status(200).json(collection);
});

const remove = catchAsync(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new ApiError(400, "Invalid id");
  const deleted = await Collection.findByIdAndDelete(req.params.id);
  if (!deleted) throw new ApiError(404, "Listing page not found");
  res.status(200).json({ deleted: true });
});

module.exports = { list, create, update, remove };
