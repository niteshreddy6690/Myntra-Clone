const router = require("express").Router();
const { roles } = require("../utils/Constants");
const { authorize } = require("../middleware/verifyToken");
const controller = require("../controllers/collectionController");

router.use(authorize(roles.admin));
router.get("/", controller.list);
router.post("/", controller.create);
router.put("/:id", controller.update);
router.delete("/:id", controller.remove);

module.exports = router;
