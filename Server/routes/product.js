const { validate, productSchema, productUpdateSchema } = require("../validators/catalogSchemas");
const router = require("express").Router();
const Product = require("../models/Product");
const Category = require("../models/Category");
const Brand = require("../models/Brand");
const productController = require("../controllers/productController");
const { roles } = require("../utils/Constants");
const { authorize } = require("../middleware/verifyToken");
const searchService = require("../services/searchServices");
const catalog = require("../services/catalogServices");
const catchAsync = require("../utils/catchAsync");

// GET All Products
// GET Category Products
// GET New Product

// Category listing and free-text search with filters, sorting and pagination.
router.get("/:combineCategory", catchAsync(async (req, res) => {
  res.status(200).json(await searchService.search(req.params.combineCategory, req.query));
}));

//Get Product Id
router.get("/find/:id", productController?.getProductId);

// PAGINATION
router.get("/prod", async (req, res) => {
  try {
    // const page = parseInt(req.query.page) - 1 || 0;
    // const limit = parseInt(req.query.limit) || 5;
    // let brand = req.query.Brand || "";
    // let gender = req.query.Gender || "";
    // let sort = req.query.sort || "-createdAt";
    // let genre = req.query.genre || "All";

    // brand = brand.split(",");
    //
    const product = await Product.find({
      categories: { $in: brand },
    });
    // .skip(page * limit)
    // .limit(limit);

    // const total = await Product.countDocuments({
    //   categories: { $regex: search, $options: "i" },
    // });

    res.status(200).json({ error: false, product });
  } catch (error) {
    res.status(500).json({ error: true, message: "Internal Server Error" });
  }
});

// related Product
router.get("/related/:id", productController.getSimilarProductByProductId);

// get All Products
router.get("/", async (req, res) => {
  const product = await Product.find({}).populate("categories");
  res.status(200).json(await catalog.withCatalog(product));
});

// Auto suggest
router.get("/search/autosuggest", catchAsync(async (req, res) => {
  res.status(200).json(await searchService.suggest(req.query.q));
}));

// create product
router.post("/", authorize(roles.admin), validate(productSchema), async (req, res) => {
  const newProduct = new Product(req.body);

  try {
    const savedProduct = await newProduct.save();
    res.status(200).json(savedProduct);
  } catch (err) {
    return res.status(500).json({ message: "Couldn't save the product" });
  }
});

// UPDATE PRODUCT
router.put("/:id/editor", authorize(roles.admin), productController.saveProductEditor);
router.put("/:id", authorize(roles.admin), validate(productUpdateSchema), productController.updateProductByProductId);

// delete Product
router.delete(
  "/:id",
  authorize(roles.admin),
  productController.deleteProductByProductId
);

module.exports = router;
