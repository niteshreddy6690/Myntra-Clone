const Cart = require("../models/Cart");
const ApiError = require("../utils/ApiError");

exports.cart = async (user) => {
  return Cart.findOne({ user, status: { $in: ["active", "checkout"] } }).populate({
    path: "items.productId",
    select: { __v: 0, createdAt: 0, updatedAt: 0 },
  });
};

exports.addItem = async (payload) => {
  try {
    const newItem = await Cart.create(payload);
    return newItem;
  } catch (err) {
    throw new ApiError("500", "Something Went Wrong");
  }
};

exports.deleteCart = async (id) => {
  try {
    const deletedCart = await Cart.findByIdAndDelete(id);
  } catch (err) {}
};
