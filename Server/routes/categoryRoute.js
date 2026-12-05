const router = require("express").Router();
const { roles } = require("../utils/Constants");
const categoryController = require("../controllers/categoryController");
const { authorize } = require("../middleware/verifyToken");
const { validate, categorySchema } = require("../validators/catalogSchemas");

router.post("/", authorize(roles.admin), validate(categorySchema), categoryController.createCategory);
router.get("/", categoryController.getAllCategory);
router.delete(
  "/:id",
  authorize(roles.admin),
  categoryController.deleteCategories
);

module.exports = router;
