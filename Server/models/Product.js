const mongoose = require("mongoose");

const ProductSchema = new mongoose.Schema({
  brand: {
    type: "string",
    required: true,
  },
  description: { type: "string", required: true },
  images: { type: Array, required: true },
  categories: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Category",
  },
  // category: { type: "string", required: true},
  size: { type: Array },
  price: { type: "number", required: true },
  mrp: { type: "number" },
  discountPercentage: { type: "number" },
  gender: { type: "string", required: true, lowercase: true },
  color: { type: "string" },
  reviews: [
    {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Review",
    },
  ],
  productRating: { type: String, default: 0 },
  noOfRatings: { type: String, default: 0 },
  inStock: { type: Boolean, default: true },
});

// Listing pages filter by category and gender and sort by price, discount or newest.
ProductSchema.index({ categories: 1, gender: 1, mrp: 1 });
ProductSchema.index({ brand: 1 });
ProductSchema.index({ gender: 1, discountPercentage: -1 });

ProductSchema.pre("save", function (next) {
  if (this.price)
    // do stuff
    this.mrp = Math.trunc(
      this.price - this.price * (this.discountPercentage / 100)
    );
  
  next();
});

ProductSchema.pre("remove", async function (next) {
  const productId = this._id;

  // Remove the product reference from all wishlists
  await Wishlist.updateMany(
    { wishlistProduct: productId },
    { $pull: { wishlistProduct: productId } }
  );

  // Remove the product reference from all carts
  await Cart.updateMany(
    { "items.productId": productId },
    { $pull: { "items.productId": productId } }
  );

  next();
});
module.exports = mongoose.model("Product", ProductSchema);
