const express = require("express");
const { roles } = require("../utils/Constants");
const { authorize } = require("../middleware/verifyToken");
const { promotion, coupon } = require("../controllers/discountController");

const routes = (handlers) => {
  const router = express.Router();
  router.use(authorize(roles.admin));
  router.get("/", handlers.list);
  router.post("/", handlers.create);
  router.put("/:id", handlers.update);
  return router;
};

module.exports = { promotionRoutes: routes(promotion), couponRoutes: routes(coupon) };
