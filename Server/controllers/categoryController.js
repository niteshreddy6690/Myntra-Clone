const Category = require("../models/Category");
const catchAsync = require("../utils/catchAsync");
const slugify = require("slugify");
const mongoose = require("mongoose");
const Product = require("../models/Product");
const ApiError = require("../utils/ApiError");

const createCategory = catchAsync(async (req, res) => {
  const { name, namepath, parentId, categoryTypes } = req.body;
  const parent = parentId || null;
  if (parent && !(await Category.exists({ _id: parent }))) {
    throw new ApiError(400, "Parent category doesn't exist");
  }
  const duplicate = await Category.findOne({ name: name.toLowerCase(), parentId: parent });
  if (duplicate) throw new ApiError(409, `"${name}" already exists here`);
  if (await Category.exists({ namepath: namepath.toLowerCase() })) {
    throw new ApiError(409, `URL name "${namepath.toLowerCase()}" is already used`);
  }
  const created = await Category.create({
    name: name.toLowerCase(),
    namepath: namepath.toLowerCase(),
    categoryTypes: categoryTypes || [],
    ...(parent ? { parentId: mongoose.Types.ObjectId(parent) } : {}),
  });
  res.status(201).send(created);
});
// const getCategory = catchAsync(async (req, res) => {});

// Get all category
const getAllCategory = catchAsync(async (req, res) => {
  let parentId = null;
  const categories = await Category.find({});
  if (!categories) return res.json("No cart Found");
  //   const allCategories = nestedCategories(categories);
  res.status(200).send(nestedCategories(categories, parentId));
});

// This is a recursive  Function
function nestedCategories(categories, parentId = null) {
  const categoryList = [];
  let category;
  if (parentId !== null && parentId !== "") {
    // 
    category = categories.filter(
      (cat) => String(cat.parentId) == String(parentId)
    );
  } else {
    // 
    category = categories.filter((cat) => cat.parentId == null);
  }
  for (let cate of category) {
    categoryList.push({
      _id: cate._id,
      name: cate.name,
      namepath: cate.namepath,
      parentId: cate.parentId,
      categoryPath: cate?.categoryPath,
      children: nestedCategories(categories, cate._id),
    });
  }
  return categoryList;
}

const getCategory = catchAsync(async (req, res) => {
  const { parentId } = req.body;
  
  const category = await Category.find({ parentId });
  
});

// Only empty categories can be removed, so no product or sub-category is left pointing at nothing.
const deleteCategories = catchAsync(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) throw new ApiError(400, "Invalid category");
  const [children, products] = await Promise.all([
    Category.countDocuments({ parentId: id }),
    Product.countDocuments({ categories: id }),
  ]);
  if (children) throw new ApiError(409, `Remove its ${children} sub-categor${children === 1 ? "y" : "ies"} first`);
  if (products) throw new ApiError(409, `${products} product${products === 1 ? " uses" : "s use"} this category. Move them first`);
  const deleted = await Category.findByIdAndDelete(id);
  if (!deleted) throw new ApiError(404, "Category doesn't exist");
  res.status(200).send(deleted);
});

module.exports = {
  createCategory,
  getAllCategory,
  getCategory,
  deleteCategories,
};
