const mongoose = require("mongoose");
const crypto = require("crypto");
const { getGateway, createIdempotentRefund } = require("./paymentGateway");
const Cart = require("../models/Cart");
const Address = require("../models/Address");
const Order = require("../models/Order");
const ApiError = require("../utils/ApiError");
const ProductVariant = require("../models/ProductVariant");
const inventory = require("./inventoryServices");
const pricing = require("./pricingServices");
const couponService = require("./couponServices");
const Promotion = require("../models/Promotion");
const Coupon = require("../models/Coupon");
const Category = require("../models/Category");

const verifySignature = (message, signature, secret) => {
  if (!secret) throw new ApiError(503, "Payment verification is not configured");
  if (typeof signature !== "string" || !/^[a-f0-9]{64}$/i.test(signature)) {
    throw new ApiError(400, "Invalid payment signature");
  }
  const expected = crypto.createHmac("sha256", secret).update(message).digest();
  if (!crypto.timingSafeEqual(Buffer.from(signature, "hex"), expected)) {
    throw new ApiError(400, "Invalid payment signature");
  }
};

const minutes = (name, fallback) => {
  const value = Number(process.env[name]);
  return (Number.isFinite(value) && value > 0 ? value : fallback) * 60000;
};
const checkoutExpiryMs = () => minutes("CHECKOUT_EXPIRY_MINUTES", 30);
const processingGraceMs = () => minutes("CHECKOUT_PROCESSING_GRACE_MINUTES", 120);
const refundSweepMs = () => minutes("CHECKOUT_REFUND_SWEEP_MINUTES", 7 * 24 * 60);

const expiresAt = (order) =>
  order.checkoutExpiresAt
    ? new Date(order.checkoutExpiresAt)
    : new Date(new Date(order.createdAt).getTime() + checkoutExpiryMs());

// Prices one cart line from the product itself (products without variants).
const quoteLegacyLine = (item) => {
  const product = item.productId;
  if (!product || !product.inStock) {
    throw new ApiError(409, "A product in your cart is unavailable");
  }
  if (!Number.isSafeInteger(item.quantity) || item.quantity < 1) {
    throw new ApiError(400, "Invalid cart quantity");
  }
  if (typeof item.size !== "string" || !Array.isArray(product.size) ||
      !product.size.includes(item.size)) {
    throw new ApiError(409, "A selected size is unavailable");
  }
  const discount = product.discountPercentage === undefined
    ? 0
    : product.discountPercentage;
  if (!Number.isFinite(product.price) || product.price <= 0 ||
      !Number.isFinite(discount) || discount < 0 || discount > 100) {
    throw new ApiError(409, "A product has invalid pricing");
  }
  return {
    originalPriceMinor: Math.round(product.price * 100),
    // Preserve the current catalog's whole-rupee discounted-price rule.
    sellingPriceMinor: Math.trunc(product.price - product.price * (discount / 100)) * 100,
    line: { productId: product._id, selectedSize: item.size, purchasedQty: item.quantity },
  };
};

// Prices one cart line from its variant and checks availability for the quantity.
const quoteVariantLine = (item, variant) => {
  const product = item.productId;
  if (!product || product.inStock === false) {
    throw new ApiError(409, "A product in your cart is unavailable");
  }
  if (!Number.isSafeInteger(item.quantity) || item.quantity < 1) {
    throw new ApiError(400, "Invalid cart quantity");
  }
  if (!variant || !variant.isActive) throw new ApiError(409, "A selected option is unavailable");
  if (inventory.available(variant) < item.quantity) {
    throw new ApiError(409, "An item in your bag is out of stock");
  }
  return {
    originalPriceMinor: variant.mrpMinor,
    sellingPriceMinor: variant.sellingPriceMinor,
    line: {
      productId: product._id,
      variantId: variant._id,
      sku: variant.sku,
      color: variant.color,
      brand: product.brand,
      description: product.description,
      selectedSize: variant.size,
      purchasedQty: item.quantity,
    },
  };
};

// adjustments[i]: { promotionId, unitDiscountMinor, couponShareMinor } for priced[i].
const totalQuote = (priced, adjustments = []) => {
  if (!priced.length) throw new ApiError(400, "Your cart is empty");
  let amountMinor = 0;
  let originalMinor = 0;
  let promotionMinor = 0;
  let couponMinor = 0;
  const items = priced.map(({ originalPriceMinor, sellingPriceMinor, line }, index) => {
    const adjustment = adjustments[index] || {};
    const unitDiscount = adjustment.unitDiscountMinor || 0;
    const promotionDiscountMinor = unitDiscount * line.purchasedQty;
    const couponDiscountMinor = adjustment.couponShareMinor || 0;
    const lineTotalMinor = (sellingPriceMinor - unitDiscount) * line.purchasedQty - couponDiscountMinor;
    originalMinor += originalPriceMinor * line.purchasedQty;
    amountMinor += lineTotalMinor;
    promotionMinor += promotionDiscountMinor;
    couponMinor += couponDiscountMinor;
    if (!Number.isSafeInteger(amountMinor) || !Number.isSafeInteger(originalMinor)) {
      throw new ApiError(400, "Cart total is too large");
    }
    return {
      ...line,
      payablePrice: (sellingPriceMinor - unitDiscount) / 100,
      promotionId: adjustment.promotionId,
      promotionDiscountMinor,
      couponDiscountMinor,
      lineTotalMinor,
    };
  });
  if (amountMinor < pricing.MIN_PAYABLE_MINOR) throw new ApiError(400, "Order total must be at least INR 1");
  return {
    items,
    amountMinor,
    originalMinor,
    originalTotal: originalMinor / 100,
    promotionDiscountMinor: promotionMinor,
    couponDiscountMinor: couponMinor,
  };
};

// Each category's id plus all of its ancestors', so parent-category discounts apply.
const categoryChains = async () => {
  const parents = new Map((await Category.find({}, { parentId: 1 }))
    .map((category) => [String(category._id), category.parentId && String(category.parentId)]));
  return (categoryId) => {
    const chain = [];
    for (let id = categoryId && String(categoryId); id && chain.length < 20; id = parents.get(id)) {
      if (chain.includes(id)) break;
      chain.push(id);
    }
    return chain;
  };
};

// Applies the live promotions and the cart's coupon to already-priced lines.
const discountsFor = async (cart, priced, { userId, now, strictCoupon }) => {
  const promotions = await Promotion.find({
    status: "active", startsAt: { $lte: now }, endsAt: { $gt: now },
  });
  const code = cart.couponCode;
  const coupon = code ? await Coupon.findOne({ code }) : null;
  const needsCategories = [...promotions, coupon].some((terms) => terms && terms.categoryIds &&
    terms.categoryIds.length);
  const chainOf = needsCategories ? await categoryChains() : () => [];
  const lines = priced.map(({ sellingPriceMinor, line }, index) => {
    const product = cart.items[index].productId;
    const categoryId = product && product.categories && (product.categories._id || product.categories);
    return {
      productId: line.productId,
      unitPriceMinor: sellingPriceMinor,
      quantity: line.purchasedQty,
      categoryChain: chainOf(categoryId),
    };
  });
  const promoted = pricing.applyPromotions(lines, promotions, now);
  const lineTotals = lines.map((line, index) =>
    (line.unitPriceMinor - promoted[index].unitDiscountMinor) * line.quantity);

  let couponResult = null;
  if (code) {
    couponResult = coupon
      ? pricing.evaluateCoupon(coupon, lines, lineTotals, {
        now,
        userUsageCount: await couponService.usageCount(coupon._id, userId),
        promotedIndexes: promoted.map((p, i) => (p.unitDiscountMinor ? i : -1)).filter((i) => i >= 0),
      })
      : { ok: false, message: "This coupon is not valid" };
    if (!couponResult.ok && strictCoupon) {
      throw new ApiError(409, `${code}: ${couponResult.message}. Remove it to continue`);
    }
  }
  const shares = couponResult && couponResult.ok ? couponResult.shares : [];
  return {
    adjustments: promoted.map((promotion, index) => ({ ...promotion, couponShareMinor: shares[index] || 0 })),
    coupon: code ? {
      code,
      applied: Boolean(couponResult.ok),
      message: couponResult.ok ? undefined : couponResult.message,
      couponId: coupon ? coupon._id : undefined,
    } : null,
  };
};

const quoteCart = (cart) => {
  if (!cart || !cart.items.length) throw new ApiError(400, "Your cart is empty");
  return totalQuote(cart.items.map(quoteLegacyLine));
};

// Prices a cart: variants (when enforced), live promotions and the cart's coupon.
const buildQuote = async (cart, { userId, now = new Date(), strictCoupon = false } = {}) => {
  if (!cart || !cart.items.length) throw new ApiError(400, "Your cart is empty");
  let priced;
  let variants = [];
  if (!inventory.variantsEnforced()) {
    priced = cart.items.map(quoteLegacyLine);
  } else {
    const productIds = cart.items.filter((item) => item.productId).map((item) => item.productId._id);
    variants = await ProductVariant.find({ productId: { $in: productIds } });
    const byProduct = new Map();
    for (const variant of variants) {
      const key = String(variant.productId);
      byProduct.set(key, [...(byProduct.get(key) || []), variant]);
    }
    priced = cart.items.map((item) => {
      const product = item.productId;
      const options = product ? byProduct.get(String(product._id)) : undefined;
      if (!options) return quoteLegacyLine(item);
      let variant;
      if (item.variantId) {
        variant = options.find((option) => String(option._id) === String(item.variantId));
      } else {
        // Carts created before variants existed: match by size, which must be unambiguous.
        const matches = options.filter((option) => option.isActive &&
          option.size === String(item.size).trim().toUpperCase());
        variant = matches.length === 1 ? matches[0] : undefined;
      }
      return quoteVariantLine(item, variant);
    });
  }
  const { adjustments, coupon } = await discountsFor(cart, priced, { userId, now, strictCoupon });
  const quote = totalQuote(priced, adjustments);
  // Totals per variant also catch the same variant appearing on several cart lines.
  const reservations = inventory.linesFromItems(quote.items);
  for (const { variantId, quantity } of reservations) {
    const variant = variants.find((option) => String(option._id) === variantId);
    if (inventory.available(variant) < quantity) {
      throw new ApiError(409, "An item in your bag is out of stock");
    }
  }
  return { ...quote, coupon, reservations };
};

const toRupees = (minor) => Math.round(minor || 0) / 100;

// Price breakdown for the storefront. Field names match what the React pages expect.
const priceSummary = ({ originalMinor, amountMinor, couponDiscountMinor = 0, couponCode, coupon }) => ({
  actualTotal: toRupees(originalMinor),
  totalMRP: toRupees(amountMinor),
  discountedMRP: toRupees(originalMinor - amountMinor - couponDiscountMinor),
  couponDiscount: toRupees(couponDiscountMinor),
  coupon: coupon || (couponCode ? { code: couponCode, applied: true } : null),
});

const orderPriceSummary = (order) => priceSummary({
  originalMinor: Math.round((order.originalTotal || 0) * 100),
  amountMinor: order.amountMinor !== undefined ? order.amountMinor : Math.round(order.totalAmount * 100),
  couponDiscountMinor: order.couponDiscountMinor,
  couponCode: order.couponCode,
});

const checkoutResponse = (order) => ({
  checkoutOrderId: order.id,
  addressId: order.addressId,
  paymentStatus: order.paymentStatus,
  data: {
    id: order.razorpayOrderId,
    amount: order.amountMinor,
    currency: order.currency,
  },
  keyId: process.env.KEY_ID,
  prices: orderPriceSummary(order),
});

const validatePayment = (order, payment, paymentId) => {
  if (payment.id !== paymentId ||
      payment.order_id !== order.razorpayOrderId ||
      payment.amount !== order.amountMinor ||
      payment.currency !== order.currency ||
      payment.status !== "captured" || payment.captured !== true ||
      (payment.amount_refunded || 0) !== 0) {
    throw new ApiError(409, "Payment is not captured for this checkout amount and currency");
  }
};

// Only what's needed to describe the payment method; Razorpay already masks card numbers.
const paymentMethodSummary = (payment) => {
  const card = payment.card || {};
  const summary = {
    method: payment.method,
    network: card.network,
    last4: card.last4,
    bank: payment.bank || card.issuer,
    wallet: payment.wallet,
  };
  return Object.fromEntries(Object.entries(summary).filter(([, value]) => typeof value === "string" && value));
};

const completePayment = async (order, paymentId, gateway = getGateway()) => {
  const payment = await gateway.payments.fetch(paymentId);
  validatePayment(order, payment, paymentId);
  const session = await mongoose.startSession();
  let completedOrder;
  try {
    await session.withTransaction(async () => {
      const current = await Order.findOne({ _id: order._id, user: order.user }).session(session);
      if (!current) throw new ApiError(404, "Checkout not found");
      if (current.paymentStatus === "completed") {
        if (current.paymentId !== paymentId) {
          throw new ApiError(409, "Checkout was completed with a different payment");
        }
        completedOrder = current;
        return;
      }
      if (current.paymentStatus === "cancelled") {
        const expired = new ApiError(409, "Checkout expired. Any captured payment will be refunded");
        expired.checkoutCancelled = true;
        throw expired;
      }
      if (current.paymentStatus !== "pending") {
        throw new ApiError(409, "Checkout cannot be completed");
      }
      const cart = await Cart.findOneAndUpdate(
        { _id: current.checkoutCartId, user: current.user, status: "checkout" },
        { $set: { status: "ordered" }, $inc: { __v: 1 } },
        { new: true, session }
      );
      if (!cart) throw new ApiError(409, "Checkout cart is not available");
      await inventory.commitStock(inventory.linesFromItems(current.items), current._id, session);
      if (current.couponId && current.couponStatus === "claimed") current.couponStatus = "redeemed";
      current.paymentId = paymentId;
      current.paymentMethod = paymentMethodSummary(payment);
      current.paymentStatus = "completed";
      current.orderStatus = [{ type: "ordered", date: new Date(), isCompleted: true }];
      current.fulfillmentStatus = "ordered";
      current.statusHistory = [{ status: "ordered", at: new Date() }];
      completedOrder = await current.save({ session });
    });
  } finally {
    await session.endSession();
  }
  return completedOrder;
};

const cancelCheckout = async (order, reason) => {
  const session = await mongoose.startSession();
  let cancelled;
  try {
    await session.withTransaction(async () => {
      const current = await Order.findOne({ _id: order._id }).session(session);
      if (!current || current.paymentStatus !== "pending") {
        cancelled = current;
        return;
      }
      const cartId = current.checkoutCartId;
      // Clearing checkoutCartId frees the unique index so the cart can check out again.
      current.cancelledCheckoutCartId = cartId;
      current.checkoutCartId = undefined;
      current.paymentStatus = "cancelled";
      current.cancelledAt = new Date();
      current.cancelReason = reason;
      await inventory.releaseStock(inventory.linesFromItems(current.items), session);
      await couponService.releaseCoupon(current, session);
      await Cart.findOneAndUpdate(
        { _id: cartId, user: current.user, status: "checkout" },
        { $set: { status: "active" }, $inc: { __v: 1 } },
        { session }
      );
      cancelled = await current.save({ session });
    });
  } finally {
    await session.endSession();
  }
  return cancelled;
};

const refundLatePayment = async (order, payment, gateway = getGateway()) => {
  if (payment.order_id !== order.razorpayOrderId ||
      payment.amount !== order.amountMinor ||
      payment.currency !== order.currency ||
      !["captured", "refunded"].includes(payment.status)) {
    throw new ApiError(409, "Payment does not match the cancelled checkout");
  }
  const claimed = await Order.findOneAndUpdate(
    {
      _id: order._id,
      paymentStatus: "cancelled",
      $or: [{ refundPaymentId: { $exists: false } }, { refundPaymentId: payment.id }],
    },
    { $set: { refundPaymentId: payment.id }, $min: { refundRequestedAt: new Date() } },
    { new: true }
  );
  if (!claimed) throw new ApiError(409, "Checkout is not eligible for a refund of this payment");
  if (claimed.refundStatus === "processed") return claimed;

  // Provider state is the source of truth: never refund more than is outstanding.
  const listed = await gateway.payments.fetchMultipleRefund(payment.id);
  const refunds = (listed && listed.items) || [];
  const failedCount = refunds.filter((refund) => refund.status === "failed").length;
  const live = refunds.filter((refund) => refund.status !== "failed");
  const remaining = payment.amount - live.reduce((sum, refund) => sum + refund.amount, 0);
  if (remaining < 0) throw new ApiError(409, "Existing refunds exceed the payment amount");
  if (remaining > 0) {
    // A failed refund needs a new key; an unanswered request safely reuses the same one.
    const created = await createIdempotentRefund(gateway, payment.id, {
      amount: remaining,
      speed: "normal",
      receipt: `chk_${String(order._id)}`,
      notes: { reason: "checkout_expired" },
    }, `late_${String(order._id)}_${failedCount}`);
    live.push(created);
    console.log("Late payment refund requested for checkout", String(order._id));
  }
  const last = live[live.length - 1];
  return Order.findOneAndUpdate(
    { _id: order._id, refundPaymentId: payment.id },
    {
      $set: {
        refundId: last.id,
        refundStatus: live.every((refund) => refund.status === "processed")
          ? "processed" : "pending",
      },
    },
    { new: true }
  );
};

const refundCancelledCheckout = async (order, paymentId, gateway) => {
  const payment = await gateway.payments.fetch(paymentId);
  await refundLatePayment(order, payment, gateway);
  return { refunded: true };
};

const settleCapturedPayment = async (order, paymentId, gateway) => {
  // Already cancelled: skip completion so repeated webhooks stay idempotent.
  if (order.paymentStatus === "cancelled") {
    return refundCancelledCheckout(order, paymentId, gateway);
  }
  try {
    return { order: await completePayment(order, paymentId, gateway) };
  } catch (err) {
    if (!err.checkoutCancelled) throw err;
    return refundCancelledCheckout(order, paymentId, gateway);
  }
};

const reconcileOrder = async (order, gateway = getGateway(), now = new Date()) => {
  const payments = await gateway.orders.fetchPayments(order.razorpayOrderId);
  const items = (payments && payments.items) || [];
  const captured = items.find((payment) => payment.status === "captured");
  if (captured) {
    const settled = await settleCapturedPayment(order, captured.id, gateway);
    return settled.refunded ? { status: "cancelled" } : { status: "completed", order: settled.order };
  }
  const expiry = expiresAt(order).getTime();
  if (items.some((payment) => payment.status === "authorized") &&
      now.getTime() < expiry + processingGraceMs()) {
    return { status: "processing", order };
  }
  if (now.getTime() >= expiry) {
    const cancelled = await cancelCheckout(order, "expired_unpaid");
    if (cancelled && cancelled.paymentStatus === "completed") {
      return { status: "completed", order: cancelled };
    }
    console.log("Expired unpaid checkout cancelled", String(order._id));
    return { status: "cancelled", order: cancelled };
  }
  return { status: "pending", order };
};

// Recent cancellations are re-checked often; older ones back off to limit API calls.
const lateRefundSweepFilter = (now) => {
  const ago = (ms) => new Date(now.getTime() - ms);
  const hour = 60 * 60000;
  const stale = (ms) => ({
    $or: [{ recoveryAttemptedAt: { $exists: false } }, { recoveryAttemptedAt: { $lte: ago(ms) } }],
  });
  return {
    paymentStatus: "cancelled",
    refundStatus: { $ne: "processed" },
    razorpayOrderId: { $exists: true },
    cancelledAt: { $gte: ago(refundSweepMs()) },
    $and: [{
      $or: [
        { cancelledAt: { $gte: ago(hour) }, ...stale(5 * 60000) },
        { cancelledAt: { $lt: ago(hour), $gte: ago(24 * hour) }, ...stale(hour) },
        { cancelledAt: { $lt: ago(24 * hour) }, ...stale(6 * hour) },
      ],
    }],
  };
};

const runCheckoutRecovery = async (gateway = getGateway(), now = new Date(), limit = 50) => {
  const summary = { completed: 0, cancelled: 0, refunded: 0, processing: 0, failed: 0 };
  const markAttempted = (order) =>
    Order.updateOne({ _id: order._id }, { $set: { recoveryAttemptedAt: now } });
  const expiredBefore = new Date(now.getTime() - checkoutExpiryMs());
  // Least recently attempted first, so repeatedly failing orders cannot starve the rest.
  const expired = await Order.find({
    paymentStatus: "pending",
    checkoutCartId: { $exists: true },
    razorpayOrderId: { $exists: true },
    $or: [
      { checkoutExpiresAt: { $lte: now } },
      { checkoutExpiresAt: { $exists: false }, createdAt: { $lte: expiredBefore } },
    ],
  }).sort({ recoveryAttemptedAt: 1, createdAt: 1 }).limit(limit);
  for (const order of expired) {
    try {
      const result = await reconcileOrder(order, gateway, now);
      if (result.status in summary) summary[result.status] += 1;
    } catch (err) {
      summary.failed += 1;
      console.error("Checkout reconciliation failed:", err.name, String(order._id));
    }
    await markAttempted(order).catch((err) => console.error("Recovery bookkeeping failed:", err.name));
  }

  // Payments captured after cancellation, whose webhook may have been missed, plus
  // refunds that are still pending or failed at the provider.
  const cancelled = await Order.find(lateRefundSweepFilter(now))
    .sort({ recoveryAttemptedAt: 1, cancelledAt: 1 }).limit(limit);
  for (const order of cancelled) {
    try {
      const payments = await gateway.orders.fetchPayments(order.razorpayOrderId);
      const paid = ((payments && payments.items) || [])
        .find((p) => ["captured", "refunded"].includes(p.status));
      if (paid) {
        await refundLatePayment(order, paid, gateway);
        summary.refunded += 1;
      }
    } catch (err) {
      summary.failed += 1;
      console.error("Late payment refund failed:", err.name, String(order._id));
    }
    await markAttempted(order).catch((err) => console.error("Recovery bookkeeping failed:", err.name));
  }
  return summary;
};

const startCheckoutRecoveryWorker = (intervalMs = 5 * 60 * 1000) => {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const summary = await runCheckoutRecovery();
      if (summary.completed || summary.cancelled || summary.refunded || summary.failed) {
        console.log("Checkout recovery:", JSON.stringify(summary));
      }
      // Lazy require: refundServices is independent of checkout, but keep startup order simple.
      const refundSummary = await require("./refundServices").runRefundSweep();
      if (refundSummary.checked) console.log("Refund sweep:", JSON.stringify(refundSummary));
    } catch (err) {
      console.error("Checkout recovery run failed:", err.name);
    } finally {
      running = false;
    }
  };
  const timer = setInterval(tick, intervalMs);
  timer.unref();
  tick();
  return timer;
};

const createCheckout = async (userId, addressId, gateway = getGateway(), retried = false) => {
  if (typeof addressId !== "string" || !/^[a-f0-9]{24}$/i.test(addressId)) {
    throw new ApiError(400, "Select a valid delivery address");
  }
  const cart = await Cart.findOne({
    user: userId, status: { $in: ["active", "checkout"] },
  }).populate("items.productId");
  if (!cart) throw new ApiError(400, "Your cart is empty");
  if (cart.status === "checkout") {
    const pending = await Order.findOne({ checkoutCartId: cart._id, user: userId });
    if (!pending) throw new ApiError(409, "Checkout needs reconciliation");
    if (pending.paymentStatus === "pending") {
      const state = await reconcileOrder(pending, gateway);
      if (state.status === "completed") return checkoutResponse(state.order);
      if (state.status === "processing") {
        throw new ApiError(409, "Payment is processing. Please retry shortly");
      }
      if (state.status === "cancelled") {
        // An expired checkout released its cart; start a fresh one once.
        if (retried) throw new ApiError(409, "Checkout needs reconciliation");
        return createCheckout(userId, addressId, gateway, true);
      }
    }
    if (String(pending.addressId) !== addressId) {
      throw new ApiError(409, "Resume checkout with its original delivery address");
    }
    return checkoutResponse(pending);
  }

  const addresses = await Address.findOne({ userId, "address._id": addressId });
  const address = addresses && addresses.address.id(addressId);
  if (!address) throw new ApiError(404, "Delivery address not found");
  const quote = await buildQuote(cart, { userId, strictCoupon: true });
  const coupon = quote.coupon && quote.coupon.applied ? quote.coupon : null;
  const checkoutId = new mongoose.Types.ObjectId();
  const providerOrder = await gateway.orders.create({
    amount: quote.amountMinor,
    currency: "INR",
    receipt: String(checkoutId),
  });
  if (providerOrder.amount !== quote.amountMinor || providerOrder.currency !== "INR" ||
      typeof providerOrder.id !== "string" || !providerOrder.id.startsWith("order_")) {
    throw new ApiError(502, "Payment provider returned an invalid order");
  }
  const session = await mongoose.startSession();
  let order;
  try {
    await session.withTransaction(async () => {
      const locked = await Cart.findOneAndUpdate(
        { _id: cart._id, user: userId, status: "active", __v: cart.__v },
        { $set: { status: "checkout" }, $inc: { __v: 1 } },
        { new: true, session }
      );
      if (!locked) throw new ApiError(409, "Cart changed. Please retry checkout");
      await inventory.reserveStock(quote.reservations, session);
      if (coupon) await couponService.claimCoupon(coupon.couponId, userId, new Date(), session);
      [order] = await Order.create([{
        _id: checkoutId,
        user: userId,
        checkoutCartId: cart._id,
        addressId,
        addressSnapshot: address.toObject(),
        items: quote.items,
        totalAmount: quote.amountMinor / 100,
        originalTotal: quote.originalTotal,
        amountMinor: quote.amountMinor,
        promotionDiscountMinor: quote.promotionDiscountMinor,
        couponId: coupon ? coupon.couponId : undefined,
        couponCode: coupon ? coupon.code : undefined,
        couponDiscountMinor: quote.couponDiscountMinor,
        couponStatus: coupon ? "claimed" : undefined,
        currency: "INR",
        razorpayOrderId: providerOrder.id,
        checkoutExpiresAt: new Date(Date.now() + checkoutExpiryMs()),
        paymentStatus: "pending",
        orderStatus: [],
      }], { session });
    });
  } finally {
    await session.endSession();
  }
  return checkoutResponse(order);
};

const verifyCheckout = async (userId, body, gateway = getGateway()) => {
  const { razorpay_order_id: providerOrderId, razorpay_payment_id: paymentId,
    razorpay_signature: signature } = body;
  if (typeof providerOrderId !== "string" || !/^order_[a-zA-Z0-9]+$/.test(providerOrderId) ||
      typeof paymentId !== "string" || !/^pay_[a-zA-Z0-9]+$/.test(paymentId)) {
    throw new ApiError(400, "Invalid payment identifiers");
  }
  const order = await Order.findOne({ user: userId, razorpayOrderId: providerOrderId });
  if (!order) throw new ApiError(404, "Checkout not found");
  verifySignature(`${order.razorpayOrderId}|${paymentId}`, signature, process.env.KEY_SECRET);
  const settled = await settleCapturedPayment(order, paymentId, gateway);
  if (settled.refunded) {
    throw new ApiError(409, "Checkout expired. Your payment will be refunded");
  }
  return settled.order;
};

const handleWebhook = async (body, signature, gateway = getGateway()) => {
  verifySignature(body, signature, process.env.RAZORPAY_WEBHOOK_SECRET);
  let event;
  try {
    event = JSON.parse(body.toString("utf8"));
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
    throw new ApiError(400, "Invalid webhook body");
  }
  if (event.event !== "payment.captured") return;
  const payment = event.payload && event.payload.payment && event.payload.payment.entity;
  if (!payment || typeof payment.order_id !== "string" || typeof payment.id !== "string") {
    throw new ApiError(400, "Invalid captured-payment event");
  }
  const order = await Order.findOne({ razorpayOrderId: payment.order_id });
  if (!order) throw new ApiError(404, "Checkout not found");
  await settleCapturedPayment(order, payment.id, gateway);
};

module.exports = { createCheckout, verifyCheckout, handleWebhook, quoteCart, buildQuote,
  priceSummary, orderPriceSummary,
  verifySignature, completePayment, cancelCheckout, refundLatePayment,
  reconcileOrder, runCheckoutRecovery, startCheckoutRecoveryWorker };
