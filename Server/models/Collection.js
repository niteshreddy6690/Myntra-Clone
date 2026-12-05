const mongoose = require("mongoose");

// A saved listing page: a URL slug plus the filter that defines which products it shows.
const collectionSchema = new mongoose.Schema(
  {
    slug: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      match: [/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug may only contain letters, numbers and hyphens"],
    },
    title: { type: String, required: true, trim: true, maxlength: 100 },
    gender: { type: String, enum: ["men", "women", "boys", "girls", "unisex"] },
    // Each category also covers its sub-categories.
    categoryIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "Category" }],
    brands: [{ type: String, trim: true }],
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

collectionSchema.index({ slug: 1 }, { unique: true });

module.exports = mongoose.model("Collection", collectionSchema);
