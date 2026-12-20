const Product = require("../models/Product");
const productService = require("../services/productServices");
const catchAsync = require("../utils/catchAsync");
const ApiError = require("../utils/ApiError");
const httpStatus = require("http-status");
const catalog = require("../services/catalogServices");
const mongoose = require("mongoose");
const ProductVariant = require("../models/ProductVariant");
const ProductSize = require("../models/ProductSize");
const StockMovement = require("../models/StockMovement");
const productEditorSchema = require("../validators/productEditorSchema");
//Get Product Id
const getProductId = catchAsync(async (req, res) => {
  const product = await Product.findById(req.params.id).populate("categories");
  if (!product) throw new ApiError(httpStatus.NOT_FOUND, "Product not found");
  const [enriched] = await catalog.withCatalog([product]);
  res.status(200).json(enriched);
});

// update the Product By Product Id
const updateProductByProductId = catchAsync(async (req, res) => {
  
  const product = await productService.getProductId(req.params.id);
  if (!product) throw new ApiError(httpStatus.NOT_FOUND, "Product not found");
  const updatedProduct = await productService.updateProductById(
    req.params.id,
    req.body
  );
  if (!updatedProduct)
    throw new ApiError(httpStatus.BAD_REQUEST, "failed to update the Product");
  res.status(httpStatus.OK).json(updatedProduct);
});

const saveProductEditor = catchAsync(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new ApiError(400, "Invalid product");
  const parsed = productEditorSchema.safeParse(req.body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new ApiError(400, `${issue.path.join(".")}: ${issue.message}`);
  }
  const { product: fields, productUpdatedAt, variants } = parsed.data;
  const session = await mongoose.startSession();
  let saved;
  try {
    await session.withTransaction(async () => {
      const product = await Product.findById(req.params.id).session(session);
      if (!product) throw new ApiError(404, "Product not found");
      if (product.updatedAt?.toISOString() !== new Date(productUpdatedAt).toISOString()) {
        throw new ApiError(409, "Product changed since loading. Refresh before saving");
      }
      const storedVariants = await ProductVariant.find({ productId: product._id }).session(session);
      const storedSizes = await ProductSize.find({ productId: product._id }).session(session);
      const byVariant = new Map(storedVariants.map((entry) => [String(entry._id), entry]));
      const bySize = new Map(storedSizes.map((entry) => [String(entry._id), entry]));
      if (storedVariants.length !== variants.length ||
          storedSizes.length !== variants.reduce((count, entry) => count + entry.sizes.length, 0)) {
        throw new ApiError(409, "Variants changed since loading. Refresh before saving");
      }
      for (const input of variants) {
        const variant = byVariant.get(input.id);
        if (!variant || variant.updatedAt?.toISOString() !== new Date(input.updatedAt).toISOString()) {
          throw new ApiError(409, "Variants changed since loading. Refresh before saving");
        }
        variant.set({ color: input.color, images: input.images, isActive: input.isActive, salesPaused: input.salesPaused });
        await variant.save({ session });
        for (const entry of input.sizes) {
          const size = bySize.get(entry.id);
          if (!size || String(size.variantId) !== input.id ||
              size.updatedAt?.toISOString() !== new Date(entry.updatedAt).toISOString()) {
            throw new ApiError(409, "Size or stock changed since loading. Refresh before saving");
          }
          if (entry.onHand < size.reserved) {
            throw new ApiError(409, `${entry.sku}: stock cannot be below ${size.reserved} held units`);
          }
          const before = size.onHand;
          size.set({
            size: entry.size, sku: entry.sku, barcode: entry.barcode || undefined,
            fitDetails: entry.fitDetails, mrpMinor: entry.mrpMinor, sellingPriceMinor: entry.sellingPriceMinor,
            onHand: entry.onHand, isActive: entry.isActive, salesPaused: entry.salesPaused,
          });
          await size.save({ session });
          if (before !== entry.onHand) {
            await StockMovement.create([{
              variantId: size._id, delta: entry.onHand - before, onHandBefore: before,
              onHandAfter: entry.onHand, reason: "correction", actor: req.user.id,
            }], { session });
          }
        }
      }
      product.set(fields);
      await product.save({ session });
      saved = {
        productUpdatedAt: product.updatedAt,
        variants: variants.map((entry) => ({
          ...byVariant.get(entry.id).toObject(),
          sizes: entry.sizes.map((size) => bySize.get(size.id).toObject()),
        })),
      };
    });
  } finally {
    await session.endSession();
  }
  res.status(200).json(saved);
});

const getSimilarProductByProductId = catchAsync(async (req, res) => {
  const similarProducts = await productService.getSimilarProduct(req.params.id);
  if (!similarProducts) throw new ApiError(httpStatus.NOT_FOUND);

  res.status(httpStatus.OK).json({
    SimilarBrandProduct: await catalog.withCatalog(similarProducts.SimilarBrandProduct),
    SimilarColorProduct: await catalog.withCatalog(similarProducts.SimilarColorProduct),
    SimilarCategoryProducts: await catalog.withCatalog(similarProducts.SimilarCategoryProducts),
  });
});

// delete product dy Id
const deleteProductByProductId = catchAsync(async (req, res) => {
  
  const deletedProduct = await productService.deleteProductById(req.params.id);
  if (!deletedProduct)
    throw new ApiError(httpStatus.NOT_FOUND, "Product Not Found");
  res.status(httpStatus.OK).json(deletedProduct);
});

module.exports = {
  getProductId,
  updateProductByProductId,
  saveProductEditor,
  getSimilarProductByProductId,
  deleteProductByProductId,
};
