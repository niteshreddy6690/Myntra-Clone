const router = require("express").Router();
const {
  getUser,
  getUsers,
  updateUser,
  getUserStats,
} = require("../controllers/userController");
const { roles } = require("../utils/Constants");
const { authorize } = require("../middleware/verifyToken");

router.get("/:id", authorize(), getUser);
router.get("/", authorize(roles.admin), getUsers);
router.put("/", authorize(), updateUser);
router.get("/stats/user", authorize(roles.admin), getUserStats);

module.exports = router;
