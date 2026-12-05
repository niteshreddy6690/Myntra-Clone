const cartService = require("../services/cartServices");
const Product = require("../models/Product");
const Order = require("../models/Order");
const ApiError = require("../utils/ApiError");
const inventory = require("../services/inventoryServices");
const checkoutService = require("../services/checkoutServices");
const couponService = require("../services/couponServices");
const { createRateLimiter } = require("../utils/rateLimit");
const { z } = require("zod");

const couponAttemptAllowed = createRateLimiter({ windowMs: 60 * 1000, max: 10 });
const guestQuoteAllowed = createRateLimiter({ windowMs: 60 * 1000, max: 60 });

const MAX_LINE_QTY = 10;
const guestItems = z.object({
  items: z.array(z.object({
    productId: z.string().regex(/^[a-f0-9]{24}$/i, "Invalid product"),
    size: z.string().trim().min(1).max(12),
    quantity: z.number().int().min(1).max(MAX_LINE_QTY),
  })).max(50, "Too many items in the bag"),
});

// Same key the browser uses for a guest line, so the bag can match prices to lines.
const guestLineId = (item) => `g-${item.productId}-${item.size}`;

// Keeps one line per product and size, adding up quantities.
const combineLines = (items) => {
  const lines = new Map();
  for (const item of items) {
    const key = guestLineId(item);
    const existing = lines.get(key);
    lines.set(key, existing
      ? { ...existing, quantity: Math.min(MAX_LINE_QTY, existing.quantity + item.quantity) }
      : { ...item });
  }
  return [...lines.values()];
};

// Server-calculated prices for an active cart, aligned to cart lines by item id.
const quotedCart = async (cart, userId) => {
  const quote = await checkoutService.buildQuote(cart, { userId });
  return {
    ...checkoutService.priceSummary({ ...quote, coupon: quote.coupon }),
    lines: quote.items.map((item, index) => ({
      itemId: cart.items[index]._id,
      price: item.lineTotalMinor / 100 + item.couponDiscountMinor / 100,
      unitPrice: item.payablePrice,
    })),
  };
};

const assertEditable = (cart) => {
  if (cart && cart.status === "checkout") {
    throw new ApiError(409, "Your cart is locked for payment. Resume checkout to complete it");
  }
};

const addItemToCart = async (req, res) => {
  const userId = req.user.id;

  const { productId, size: requestedSize, quantity = 1, gId, variantId } = req.body;
  let size = requestedSize;

  try {
    let cart = await cartService.cart(userId);
    assertEditable(cart);
    let productDetails = await Product.findById(productId);
    if (!productDetails) {
      return res.status(500).json({
        type: "Not Found",
        msg: "Invalid request",
      });
    }
    // With variant inventory on, the selected size resolves to an exact purchasable variant.
    let variant = null;
    if (inventory.variantsEnforced()) {
      variant = await inventory.resolveVariant({
        productId, variantId, size, color: productDetails.color,
      });
      if (variant) {
        size = variant.size;
        if (quantity > 0 && inventory.available(variant) < quantity) {
          throw new ApiError(409, "This size is out of stock");
        }
      }
    }
    //--If Cart Exists ----
    if (cart) {
      //---- check if index exists ----
      const indexFound = cart.items.findIndex(
        (item) => item.productId.id == productId && item.size == size
      );

      //------this removes an item from the the cart if the quantity is set to zero,We can use this method to remove an item from the list  -------
      if (indexFound !== -1 && quantity <= 0) {
        cart.items.splice(indexFound, 1);
        if (cart.items.length == 0) {
          // cart.subTotal = 0;
        } else {
          cart.subTotal = cart.items
            .map((item) => item.total)
            .reduce((acc, next) => acc + next);
        }
      }
      //----------check if product exist,just add the previous quantity with the new quantity and update the total price-------
      else if (indexFound !== -1) {
        const sameSize = cart.items[indexFound].size == size;
        if (sameSize) {
          cart.items[indexFound].quantity =
            cart.items[indexFound].quantity + quantity;
          // cart.items[indexFound].total =
          //   cart.items[indexFound].quantity * productDetails.price;
          cart.items[indexFound].price = productDetails.price;
          //
        } else {
          cart.items.push({
            productId: productId,
            quantity: quantity,
            size: size,
            variantId: variant ? variant._id : undefined,
          });
        }
      }
      //----Check if Quantity is Greater than 0 then add item to items Array ----
      else if (quantity > 0) {
        cart.items.push({
          productId: productId,
          quantity: quantity,
          size: size,
          variantId: variant ? variant._id : undefined,
        });
      }
      //----if quantity of price is 0 throw the error -------
      else {
        return res.status(400).json({
          type: "Invalid",
          msg: "Invalid request",
        });
      }
      let data = await cart.save();
      res.status(200).json({ data, productDetails });
    }
    //------------ if there is no user with a cart...it creates a new cart and then adds the item to the cart that has been created------------
    else {
      const cartData = {
        user: userId,
        items: [
          {
            productId: productId,
            quantity: quantity,
            size: size,
            variantId: variant ? variant._id : undefined,
          },
        ],
      };
      cart = await cartService.addItem(cartData);
      let data = await cart.save();
      res.json(data);
    }
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ message: err.message });
    }
    if (err.name === "VersionError") {
      return res.status(409).json({ message: "Cart changed or is locked for payment. Please refresh" });
    }
    res.status(400).json({
      type: "Invalid",
      msg: "Something Went Wrong",
      err: err,
    });
  }
};

const getCart = async (req, res) => {
  const userId = req.user.id;
  try {
    let cart = await cartService.cart(userId);
    if (!cart) {
      return res.status(200).json({
        msg: "No active Cart found for the user",
      });
    }
    if (cart.status === "checkout") {
      const checkout = await Order.findOne({ checkoutCartId: cart._id, user: userId });
      if (!checkout) throw new ApiError(409, "Checkout needs reconciliation");
      // A locked bag shows the prices saved at checkout, never fresh catalog prices.
      return res.status(200).json({
        cart,
        ...checkoutService.orderPriceSummary(checkout),
        lines: checkout.items.map((item, index) => ({
          itemId: cart.items[index] && cart.items[index]._id,
          price: item.lineTotalMinor !== undefined
            ? (item.lineTotalMinor + (item.couponDiscountMinor || 0)) / 100
            : item.payablePrice * item.purchasedQty,
          unitPrice: item.payablePrice,
        })),
        checkoutAddressId: checkout.addressId,
        checkoutAddress: checkout.addressSnapshot,
      });
    }
    try {
      return res.status(200).json({ cart, ...(await quotedCart(cart, userId)) });
    } catch (err) {
      if (!err.statusCode) throw err;
      // Show the bag anyway, with the reason it cannot be checked out yet.
      return res.status(200).json({
        cart, totalMRP: 0, actualTotal: 0, discountedMRP: 0, couponDiscount: 0, quoteError: err.message,
      });
    }
  } catch (err) {
    return sendError(res, err, "Cart retrieval failed:");
  }
};

const emptyCart = async (req, res) => {
  try {
    let cart = await cartRepository.cart();
    cart.items = [];
    let data = await cart.save();
    res.status(200).json({
      type: "success",
      mgs: "Cart Has been emptied",
      data: data,
    });
    z;
  } catch (err) {
    res.status(400).json({
      type: "Invalid",
      msg: "Something Went Wrong",
      err: err,
    });
  }
};

const deleteItemInCart = async (req, res) => {
  const userId = req.user.id;
  const { productId } = req.body;
  let cart = await cartService.cart(userId);
  try {
    assertEditable(cart);
    if (!cart) return res.status(404).json({ message: "Cart not found" });
    const itemIndex = cart.items.findIndex((item) => item.id == productId);
    var deletedProduct;
    if (itemIndex >= 0) {
      deletedProduct = cart.items[itemIndex];
      cart.items.splice(itemIndex, 1);
      cart = await cart.save();
      if (cart.items.length > 0) {
        let deletedCart = await cartService.cart(cart.id);
      }
    } else {
    }
  } catch (err) {
    console.error("Cart deletion failed:", err.name);
    return res.status(err.statusCode || (err.name === "VersionError" ? 409 : 500))
      .json({ message: err.statusCode ? err.message : "Unable to update cart. Please refresh" });
  }

  res.status(200).json({ deletedProduct });
};

const updateCartItemSizeAndQuantity = async (req, res) => {
  const { productId, selectedSize, productGId, productQnt } = req.body;
  const userId = req.user.id;
  var cart = await cartService.cart(userId);

  try {
    assertEditable(cart);
    if (!cart) return res.status(404).json({ message: "Cart not found" });
    if (cart) {
      const CartProductItemIndex = cart.items.findIndex(
        (item) => item.id == productGId
      );
      if (selectedSize) {
        const indexFoundForSameSelectedSize = cart.items.findIndex(
          (item) => item.productId.id == productId && item.size == selectedSize
        );
        if (
          indexFoundForSameSelectedSize > -1 &&
          CartProductItemIndex > -1 &&
          CartProductItemIndex != indexFoundForSameSelectedSize
        ) {
          cart.items[indexFoundForSameSelectedSize].size = selectedSize;
          cart.items[indexFoundForSameSelectedSize].quantity =
            cart.items[CartProductItemIndex].quantity +
            cart.items[indexFoundForSameSelectedSize].quantity;
          cart.items.splice(CartProductItemIndex, 1);
        } else {
          cart.items[CartProductItemIndex].size = selectedSize;
        }
      }

      if (productQnt) {
        cart.items[CartProductItemIndex].quantity = productQnt;
      }

      let data = await cart.save();
      res.status(200).json({ data });
    }
  } catch (error) {
    console.error("Cart update failed:", error.name);
    return res.status(error.statusCode || (error.name === "VersionError" ? 409 : 500))
      .json({ message: error.statusCode ? error.message : "Unable to update cart. Please refresh" });
  }
};

const sendError = (res, err, fallback) => {
  if (err.statusCode) return res.status(err.statusCode).json({ message: err.message });
  if (err.name === "VersionError") {
    return res.status(409).json({ message: "Your bag changed. Please refresh and try again" });
  }
  console.error(fallback, err.name);
  return res.status(500).json({ message: "Something went wrong. Please try again" });
};

const applyCoupon = async (req, res) => {
  const userId = req.user.id;
  try {
    if (!couponAttemptAllowed(String(userId))) {
      throw new ApiError(429, "Too many coupon attempts. Please wait a minute");
    }
    const code = couponService.normalizeCode(req.body && req.body.code);
    const cart = await cartService.cart(userId);
    if (!cart || !cart.items.length) throw new ApiError(400, "Add items to your bag first");
    assertEditable(cart);
    cart.couponCode = code;
    const summary = await quotedCart(cart, userId);
    if (!summary.coupon || !summary.coupon.applied) {
      throw new ApiError(400, summary.coupon ? summary.coupon.message : "This coupon is not valid");
    }
    await cart.save();
    return res.status(200).json({ cart, ...summary });
  } catch (err) {
    return sendError(res, err, "Coupon apply failed:");
  }
};

const removeCoupon = async (req, res) => {
  const userId = req.user.id;
  try {
    const cart = await cartService.cart(userId);
    if (!cart) throw new ApiError(404, "Cart not found");
    assertEditable(cart);
    cart.couponCode = undefined;
    await cart.save();
    return res.status(200).json({ cart, ...(await quotedCart(cart, userId)) });
  } catch (err) {
    return sendError(res, err, "Coupon removal failed:");
  }
};

// Prices a bag kept in the browser before sign-in. Nothing is saved.
const guestCart = async (req, res) => {
  try {
    if (!guestQuoteAllowed(req.ip)) throw new ApiError(429, "Too many requests. Try again in a minute");
    const parsed = guestItems.safeParse(req.body || {});
    if (!parsed.success) throw new ApiError(400, parsed.error.issues[0].message);
    const lines = combineLines(parsed.data.items);
    const products = await Product.find({ _id: { $in: lines.map((l) => l.productId) } })
      .select({ __v: 0, createdAt: 0, updatedAt: 0, reviews: 0 }).lean();
    const byId = new Map(products.map((p) => [String(p._id), p]));
    // Lines for deleted products are dropped and reported so the browser can forget them.
    const removed = lines.filter((l) => !byId.has(l.productId)).map(guestLineId);
    const items = lines.filter((l) => byId.has(l.productId)).map((l) => ({
      _id: guestLineId(l), productId: byId.get(l.productId), size: l.size, quantity: l.quantity,
    }));
    const cart = { items, guest: true };
    if (!items.length) return res.status(200).json({ cart, removed, totalMRP: 0, actualTotal: 0, discountedMRP: 0, couponDiscount: 0 });
    try {
      return res.status(200).json({ cart, removed, ...(await quotedCart(cart, undefined)) });
    } catch (err) {
      if (!err.statusCode) throw err;
      return res.status(200).json({
        cart, removed, totalMRP: 0, actualTotal: 0, discountedMRP: 0, couponDiscount: 0, quoteError: err.message,
      });
    }
  } catch (err) {
    return sendError(res, err, "Guest cart failed:");
  }
};

// Adds the guest bag to the signed-in user's cart after login.
const mergeGuestCart = async (req, res) => {
  const userId = req.user.id;
  try {
    const parsed = guestItems.safeParse(req.body || {});
    if (!parsed.success) throw new ApiError(400, parsed.error.issues[0].message);
    const lines = combineLines(parsed.data.items);
    let cart = await cartService.cart(userId);
    // A cart locked for payment is left alone; the guest items stay in the browser.
    if (cart && cart.status === "checkout") {
      return res.status(409).json({ message: "Finish or cancel your pending payment before adding these items" });
    }
    const products = await Product.find({ _id: { $in: lines.map((l) => l.productId) } }).select("size inStock color").lean();
    const byId = new Map(products.map((p) => [String(p._id), p]));
    const skipped = [];
    const toAdd = [];
    for (const line of lines) {
      const product = byId.get(line.productId);
      if (!product || product.inStock === false || !(product.size || []).includes(line.size)) {
        skipped.push(guestLineId(line));
        continue;
      }
      let variant = null;
      if (inventory.variantsEnforced()) {
        variant = await inventory.resolveVariant({ productId: line.productId, size: line.size, color: product.color });
      }
      toAdd.push({ ...line, variantId: variant ? variant._id : undefined });
    }
    if (!cart && toAdd.length) {
      cart = await cartService.addItem({ user: userId, items: [] });
    }
    for (const line of toAdd) {
      const existing = cart.items.find((item) =>
        String(item.productId && item.productId._id ? item.productId._id : item.productId) === line.productId && item.size === line.size);
      if (existing) existing.quantity = Math.min(MAX_LINE_QTY, existing.quantity + line.quantity);
      else cart.items.push({ productId: line.productId, size: line.size, quantity: line.quantity, variantId: line.variantId });
    }
    if (cart && toAdd.length) await cart.save();
    return res.status(200).json({ added: toAdd.length, skipped });
  } catch (err) {
    if (err.name === "VersionError") return res.status(409).json({ message: "Your cart changed. Please try again" });
    return sendError(res, err, "Guest cart merge failed:");
  }
};

module.exports = {
  guestCart,
  mergeGuestCart,
  applyCoupon,
  removeCoupon,
  addItemToCart,
  updateCartItemSizeAndQuantity,
  deleteItemInCart,
  emptyCart,
  getCart,
};
