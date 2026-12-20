const router = require("express").Router();
const Cart = require("../models/Cart");
const Product = require("../models/Product");
const { roles } = require("../utils/Constants");
const cartController = require("../controllers/cartController");
const { authorize } = require("../middleware/verifyToken");

router.post("/guest", cartController.guestCart);
router.post("/merge", authorize(), cartController.mergeGuestCart);
router.post("/", authorize(), cartController.addItemToCart);
router.get("/", authorize(), cartController.getCart);
router.post("/selection", authorize(), cartController.updateSelection);
router.post("/actions", authorize(), cartController.bulkAction);
router.delete("/empty-cart", authorize(roles.admin), cartController.emptyCart);
router.post("/delete", authorize(), cartController.deleteItemInCart);
router.post("/coupon", authorize(), cartController.applyCoupon);
router.delete("/coupon", authorize(), cartController.removeCoupon);
router.post(
  "/update",
  authorize(),
  cartController.updateCartItemSizeAndQuantity
);

module.exports = router;
