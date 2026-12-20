const mongoose = require("mongoose");

const ProductSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 200 },
  description: { type: String, trim: true, default: "", maxlength: 2000 },
  brand: { type: String, required: true, trim: true, maxlength: 60 },
  categories: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Category",
  },
  gender: {
    type: String,
    required: true,
    lowercase: true,
    enum: ["men", "women", "boys", "girls", "unisex"],
  },
  reviews: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: "Review",
  }],
  productRating: { type: String, default: 0 },
  noOfRatings: { type: String, default: 0 },
}, { timestamps: true });

ProductSchema.index({ categories: 1, gender: 1 });
ProductSchema.index({ brand: 1 });

module.exports = mongoose.model("Product", ProductSchema);
