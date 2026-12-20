const router = require("express").Router();
const { roles } = require("../utils/Constants");
const { authorize } = require("../middleware/verifyToken");
const controller = require("../controllers/variantController");

router.use(authorize(roles.admin));
router.get("/product/:productId", controller.listForProduct);
router.post("/", controller.createVariant);
router.put("/:id", controller.updateVariant);
router.post("/:variantId/sizes", controller.createSize);
router.put("/sizes/:id", controller.updateSize);
router.post("/:id/stock", controller.adjustVariantStock);
router.get("/:id/movements", controller.listMovements);

module.exports = router;
