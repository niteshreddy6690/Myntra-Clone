const httpStatus = require("http-status");
const WhishList = require("../models/Wishlist");
const catchAsync = require("../utils/catchAsync");
const productServices = require("../services/productServices");
const ApiError = require("../utils/ApiError");

const addItemToWishList = catchAsync(async (req, res) => {
  const userId = req?.user?.id;
  const product = await productServices.getProductId(req.body.id);
  if (!product) {
    throw new ApiError(httpStatus.NOT_FOUND, "Product not found");
  }
  const containProductInWishlist = await WhishList.findOne({
    wishlistProduct: product._id,
    user: userId,
  });
  if (containProductInWishlist) {
    return res.status(httpStatus.OK).send("Product is already in wishlist");
  }
  const wlist = await WhishList.create({ wishlistProduct: product, user: userId });
  res.status(httpStatus.CREATED).send(wlist);
});

const getWishlist = catchAsync(async (req, res) => {
  const userId = req.user.id;
  const wishlistProducts = await WhishList.find({ user: userId }).populate(
    "wishlistProduct"
  );
  res.status(httpStatus.OK).send(wishlistProducts);
});

const removeProductFromWishlist = catchAsync(async (req, res) => {
  const userId = req.user.id;
  // Scoped to the owner: findByIdAndDelete would ignore the user condition.
  const removedProduct = await WhishList.findOneAndDelete({
    _id: req.params.id,
    user: userId,
  }).populate({ path: "wishlistProduct" });
  res.status(httpStatus.OK).send({ removedProduct });
});

const findProductInWishlist = catchAsync(async (req, res) => {
  const userId = req.user.id;
  const product = await WhishList.findOne({
    wishlistProduct: req.params.id,
    user: userId,
  });
  if (!product) {
    throw new ApiError(httpStatus.NOT_FOUND, "Product not found in wishlist");
  }
  res.status(httpStatus.OK).send(product);
});
module.exports = {
  addItemToWishList,
  getWishlist,
  removeProductFromWishlist,
  findProductInWishlist,
};
