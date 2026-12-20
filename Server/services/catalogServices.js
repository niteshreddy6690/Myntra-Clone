const ProductVariant = require("../models/ProductVariant");
const ProductSize = require("../models/ProductSize");

const available = (size, variant) =>
  !size.salesPaused && !variant.salesPaused && size.onHand - size.reserved > 0;
const sizeRank = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "3XL", "FREE SIZE"];
const compareSizes = (a, b) => {
  const left = sizeRank.indexOf(a);
  const right = sizeRank.indexOf(b);
  if (left !== -1 || right !== -1) {
    return (left === -1 ? sizeRank.length : left) -
      (right === -1 ? sizeRank.length : right);
  }
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
};

const withCatalog = async (documents) => {
  const products = documents.map((document) =>
    typeof document.toObject === "function" ? document.toObject() : { ...document }
  );
  if (!products.length) return [];

  const productIds = products.map((product) => product._id);
  const variants = await ProductVariant.find({
    productId: { $in: productIds },
    isActive: true,
  }).sort({ color: 1 }).lean();
  const variantIds = variants.map((variant) => variant._id);
  const sizes = variantIds.length
    ? await ProductSize.find({
      productId: { $in: productIds },
      variantId: { $in: variantIds },
      isActive: true,
    }).sort({ size: 1 }).lean()
    : [];
  const sizesByVariant = new Map();
  const variantsByProduct = new Map();
  for (const size of sizes) {
    const key = String(size.variantId);
    sizesByVariant.set(key, [...(sizesByVariant.get(key) || []), size]);
  }
  for (const variant of variants) {
    const key = String(variant.productId);
    variantsByProduct.set(key, [...(variantsByProduct.get(key) || []), {
      _id: variant._id,
      color: variant.color,
      images: variant.images || [],
      sizes: (sizesByVariant.get(String(variant._id)) || []).map((size) => ({
        _id: size._id,
        size: size.size,
        mrpMinor: size.mrpMinor,
        sellingPriceMinor: size.sellingPriceMinor,
        available: available(size, variant),
      })),
    }]);
  }

  return products.map((product) => {
    const productVariants = variantsByProduct.get(String(product._id)) || [];
    const entries = productVariants.flatMap((variant) => variant.sizes.map((size) => ({
      ...size,
      color: variant.color,
    })));
    const lowest = entries.reduce((best, entry) =>
      !best || entry.sellingPriceMinor < best.sellingPriceMinor ? entry : best, null);
    const images = productVariants.find((variant) => variant.images.length)?.images || [];
    const sizesList = [...new Set(entries.map((entry) => entry.size))].sort(compareSizes);
    const colors = [...new Set(productVariants.map((variant) => variant.color))];
    const discountPercentage = lowest && lowest.mrpMinor > 0
      ? Math.round((1 - lowest.sellingPriceMinor / lowest.mrpMinor) * 100)
      : 0;

    return {
      ...product,
      variants: productVariants,
      displayImages: images,
      displayImage: images[0] || null,
      displayPriceMinor: lowest ? lowest.sellingPriceMinor : null,
      displayMrpMinor: lowest ? lowest.mrpMinor : null,
      displayPrice: lowest ? lowest.sellingPriceMinor / 100 : null,
      displayMrp: lowest ? lowest.mrpMinor / 100 : null,
      discountPercentage,
      sizeOptions: sizesList,
      colors,
      inStock: entries.some((entry) => entry.available),
    };
  });
};

module.exports = { withCatalog };
