const router = require("express").Router();
const Order = require("../models/Order");
const {
  createOrder, getOrders, getOrder, cancelOrder, requestReturn, listOrderCards,
} = require("../controllers/orderController");
const { authorize } = require("../middleware/verifyToken");

// router.post("/addOrder", authorize(), orderController.addOrder);
// router.get("/getOrders", authorize(), orderController.getOrders);

//

router.post("/addOrder", authorize(), createOrder);
router.get("/getOrders", authorize(), getOrders);
router.get("/list", authorize(), listOrderCards);
router.get("/:id", authorize(), getOrder);
router.post("/:id/cancel", authorize(), cancelOrder);
router.post("/:id/returns", authorize(), requestReturn);

module.exports = router;
