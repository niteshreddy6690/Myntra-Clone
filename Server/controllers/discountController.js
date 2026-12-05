const mongoose = require("mongoose");
const catchAsync = require("../utils/catchAsync");
const ApiError = require("../utils/ApiError");
const Promotion = require("../models/Promotion");
const Coupon = require("../models/Coupon");

const SHARED = ["discountType", "value", "maxDiscountMinor", "startsAt", "endsAt", "status",
  "productIds", "categoryIds"];
const RULES = {
  promotion: { Model: Promotion, create: ["name", "priority", ...SHARED], update: ["name", "priority", ...SHARED] },
  coupon: {
    Model: Coupon,
    create: ["code", "description", "minSubtotalMinor", "excludePromotedItems", "usageLimit",
      "perUserLimit", ...SHARED],
    // The code is permanent: customers and past orders refer to it.
    update: ["description", "minSubtotalMinor", "excludePromotedItems", "usageLimit", "perUserLimit", ...SHARED],
  },
};

const pick = (body, allowed) => {
  const unknown = Object.keys(body || {}).filter((key) => !allowed.includes(key));
  if (unknown.length) throw new ApiError(400, `Unsupported field: ${unknown[0]}`);
  for (const key of ["productIds", "categoryIds"]) {
    if (body[key] !== undefined && (!Array.isArray(body[key]) ||
        !body[key].every((id) => mongoose.isValidObjectId(id)))) {
      throw new ApiError(400, `${key} must be a list of ids`);
    }
  }
  return body || {};
};

const validId = (id) => {
  if (!mongoose.isValidObjectId(id)) throw new ApiError(400, "Invalid id");
  return id;
};

const handlers = (kind) => {
  const { Model, create, update } = RULES[kind];
  return {
    list: catchAsync(async (req, res) => {
      res.status(200).json(await Model.find({}).sort({ createdAt: -1 }).limit(200));
    }),
    create: catchAsync(async (req, res) => {
      res.status(201).json(await Model.create(pick(req.body, create)));
    }),
    update: catchAsync(async (req, res) => {
      const fields = pick(req.body, update);
      if (fields.perUserLimit === null) throw new ApiError(400, "perUserLimit cannot be cleared");
      const doc = await Model.findById(validId(req.params.id));
      if (!doc) throw new ApiError(404, `${kind} not found`);
      // null clears an optional field such as usageLimit or maxDiscountMinor.
      for (const [key, value] of Object.entries(fields)) doc.set(key, value === null ? undefined : value);
      await doc.save();
      res.status(200).json(doc);
    }),
  };
};

module.exports = { promotion: handlers("promotion"), coupon: handlers("coupon") };
