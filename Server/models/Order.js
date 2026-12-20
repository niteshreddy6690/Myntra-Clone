const mongoose = require("mongoose");

// const orderSchema = new mongoose.Schema({
//   user: {
//     type: mongoose.Schema.Types.ObjectId,
//     ref: "User",
//     required: true,
//   },
//   addressId: {
//     type: mongoose.Schema.Types.ObjectId,
//     ref: "UserAddress.address",
//     required: true,
//   },
//   orderDate: {
//     type: Date,
//     default: Date.now,
//   },
//   itemsOrdered: {
//     type: Array,
//     required: true,
//   },
//   totalCost: {
//     type: Number,
//     required: true,
//   },
// });

// const Order = mongoose.model("Order", orderSchema);

// module.exports = Order;

const orderSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    addressId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "UserAddress.address",
      required: true,
    },
    totalAmount: {
      type: Number,
      required: true,
    },
    items: [
      {
        productId: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "Product",
        },
        payablePrice: {
          type: Number,
          required: true,
        },
        purchasedQty: {
          type: Number,
          required: true,
        },
        selectedSize: {
          type: String,
        },
        variantId: { type: mongoose.Schema.Types.ObjectId, ref: "ProductSize" },
        promotionId: { type: mongoose.Schema.Types.ObjectId, ref: "Promotion" },
        promotionDiscountMinor: { type: Number },
        couponDiscountMinor: { type: Number },
        // Amount paid for this line after all discounts; the basis for refunds.
        lineTotalMinor: { type: Number },
        // Units claimed by open or completed returns, and units/amount already refunded.
        returnQty: { type: Number, default: 0 },
        refundedQty: { type: Number, default: 0 },
        refundedMinor: { type: Number, default: 0 },
        sku: { type: String },
        color: { type: String },
        image: { type: String },
        brand: { type: String },
        description: { type: String },
      },
    ],
    paymentStatus: {
      type: String,
      enum: ["pending", "completed", "cancelled", "refund"],
      required: true,
    },
    paymentType: {
      type: String,
      enum: ["cod", "card", "upi"],
    },
    orderStatus: [
      {
        type: {
          type: String,
          enum: ["ordered", "packed", "shipped", "delivered", "cancelled"],
        },
        date: {
          type: Date,
        },
        isCompleted: {
          type: Boolean,
          default: false,
        },
      },
    ],
    paymentId: {
      type: String,
    },
    // How the customer paid, for "refund added to ... card ending 1420". Never full card numbers.
    paymentMethod: {
      method: String,
      network: String,
      last4: String,
      bank: String,
      wallet: String,
    },
    // Current fulfillment state; orderStatus keeps the customer-visible timeline.
    fulfillmentStatus: {
      type: String,
      enum: ["ordered", "packed", "shipped", "delivered", "cancelled"],
    },
    statusHistory: [
      {
        status: String,
        at: Date,
        actor: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        note: String,
      },
    ],
    shipment: {
      carrier: String,
      trackingNumber: String,
      shippedAt: Date,
    },
    deliveredAt: { type: Date },
    orderCancelledAt: { type: Date },
    orderCancelReason: { type: String },
    // Total refunded or being refunded to the customer, in paise.
    refundedMinor: { type: Number, default: 0 },
    checkoutCartId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "cart",
    },
    checkoutItemIds: { type: [mongoose.Schema.Types.ObjectId], default: undefined },
    razorpayOrderId: { type: String },
    checkoutExpiresAt: { type: Date },
    cancelledAt: { type: Date },
    cancelReason: { type: String },
    cancelledCheckoutCartId: { type: mongoose.Schema.Types.ObjectId },
    refundPaymentId: { type: String },
    refundId: { type: String },
    refundStatus: { type: String, enum: ["pending", "processed"] },
    refundRequestedAt: { type: Date },
    recoveryAttemptedAt: { type: Date },
    amountMinor: { type: Number },
    promotionDiscountMinor: { type: Number },
    couponId: { type: mongoose.Schema.Types.ObjectId, ref: "Coupon" },
    couponCode: { type: String },
    couponDiscountMinor: { type: Number },
    couponStatus: { type: String, enum: ["claimed", "redeemed", "released"] },
    currency: { type: String },
    originalTotal: { type: Number },
    addressSnapshot: {
      name: String,
      mobileNumber: String,
      pinCode: String,
      locality: String,
      streetAddress: String,
      city: String,
      state: String,
      landmark: String,
    },
  },
  { timestamps: true }
);

orderSchema.index(
  { checkoutCartId: 1 },
  { unique: true, partialFilterExpression: { checkoutCartId: { $type: "objectId" } } }
);
orderSchema.index(
  { razorpayOrderId: 1 },
  { unique: true, partialFilterExpression: { razorpayOrderId: { $type: "string" } } }
);
orderSchema.index(
  { paymentId: 1 },
  { unique: true, partialFilterExpression: { checkoutCartId: { $type: "objectId" }, paymentId: { $type: "string" } } }
);

module.exports = mongoose.model("Order", orderSchema);
