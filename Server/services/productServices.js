const Product = require("../models/Product");
const ProductVariant = require("../models/ProductVariant");
const mongoose = require("mongoose");
//Get Product Id
const getProductId = async (id) => {
  return Product.findById(id).populate("reviews");
};

const updateProductById = async (id, bodyData) => {
  return Product.findByIdAndUpdate(
    id,
    {
      $set: bodyData,
    },
    { new: true, runValidators: true }
  );
};

const getSimilarProduct = async (id) => {
  const product = await Product.findById(id).populate([
    "categories",
    "reviews",
  ]);

  
  const SimilarBrandProduct = await Product.find({
    _id: { $ne: product.id },
    categories: product.categories._id,
    gender: product.gender,
    brand: product.brand,
  }).populate("categories");

  const colors = await ProductVariant.distinct("color", { productId: product._id, isActive: true });
  const similarColorIds = await ProductVariant.distinct("productId", {
    color: { $in: colors },
    isActive: true,
    productId: { $ne: product._id },
  });
  const SimilarColorProduct = await Product.find({
    _id: { $in: similarColorIds },
    gender: product.gender,
    categories: product.categories._id,
  }).populate("categories");

  const SimilarCategoryProducts = await Product.find({
    _id: { $ne: product.id },
    categories: product.categories._id,
    gender: product.gender,
  });
  return { SimilarBrandProduct, SimilarColorProduct, SimilarCategoryProducts };
};

const deleteProductById = async (id) => {
  return Product.findByIdAndDelete(id);
};
module.exports = {
  getProductId,
  updateProductById,
  getSimilarProduct,
  deleteProductById,
};
