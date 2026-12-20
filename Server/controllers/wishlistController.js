const httpStatus = require("http-status");
const WhishList = require("../models/Wishlist");
const catchAsync = require("../utils/catchAsync");
const productServices = require("../services/productServices");
const ApiError = require("../utils/ApiError");
const catalog = require("../services/catalogServices");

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
  const products = await catalog.withCatalog(wishlistProducts.map((item) => item.wishlistProduct).filter(Boolean));
  const byId = new Map(products.map((product) => [String(product._id), product]));
  const result = wishlistProducts.map((item) => ({
    ...item.toObject(),
    wishlistProduct: byId.get(String(item.wishlistProduct && item.wishlistProduct._id)) || item.wishlistProduct,
  }));
  res.status(httpStatus.OK).send(result);
});

const removeProductFromWishlist = catchAsync(async (req, res) => {
  const userId = req.user.id;
  // Scoped to the owner: findByIdAndDelete would ignore the user condition.
  const removedProduct = await WhishList.findOneAndDelete({
    _id: req.params.id,
    user: userId,
  }).populate({ path: "wishlistProduct" });
  if (removedProduct?.wishlistProduct) {
    const [product] = await catalog.withCatalog([removedProduct.wishlistProduct]);
    removedProduct.wishlistProduct = product;
  }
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
