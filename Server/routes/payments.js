const router = require("express").Router();
const checkoutService = require("../services/checkoutServices");
const catchAsync = require("../utils/catchAsync");
const { authorize } = require("../middleware/verifyToken");

router.post("/orders", authorize(), catchAsync(async (req, res) => {
  const checkout = await checkoutService.createCheckout(req.user.id, req.body.addressId);
  res.status(200).json(checkout);
}));

router.post("/verify", authorize(), catchAsync(async (req, res) => {
  const order = await checkoutService.verifyCheckout(req.user.id, req.body);
  res.status(200).json({ paymentId: order.paymentId, order, message: "Payment verified successfully" });
}));

const webhook = catchAsync(async (req, res) => {
  await checkoutService.handleWebhook(req.body, req.get("x-razorpay-signature"));
  res.status(200).json({ received: true });
});

module.exports = router;
module.exports.webhook = webhook;
