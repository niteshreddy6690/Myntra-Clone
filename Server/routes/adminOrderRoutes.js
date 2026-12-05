const router = require("express").Router();
const { roles } = require("../utils/Constants");
const { authorize } = require("../middleware/verifyToken");
const controller = require("../controllers/adminOrderController");

router.use(authorize(roles.admin));
router.get("/dashboard", controller.dashboard);
router.get("/orders", controller.listOrders);
router.put("/orders/:id/status", controller.updateOrderStatus);
router.get("/returns", controller.listReturns);
router.put("/returns/:id", controller.reviewReturn);
router.get("/refunds", controller.listRefunds);
router.post("/refunds/:id/retry", controller.retryRefund);

module.exports = router;
