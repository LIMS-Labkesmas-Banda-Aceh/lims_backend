const express = require("express");
const router = express.Router();
const userController = require("../controllers/userController");
const { authenticate, authorize } = require("../middleware/authMiddleware");

// Public routes
router.post("/login", userController.login);

// Protected routes
router.get("/profile", authenticate, userController.getProfile);
router.put("/profile", authenticate, userController.updateProfile);

// Admin-only routes
router.post(
  "/register",
  authenticate,
  authorize(["admin"]),
  userController.register,
); // <-- Dipindah ke sini jika register hanya untuk Admin
router.get("/", authenticate, authorize(["admin"]), userController.getAllUsers);
router.put(
  "/:id",
  authenticate,
  authorize(["admin"]),
  userController.updateUser,
);
router.delete(
  "/:id",
  authenticate,
  authorize(["admin"]),
  userController.deleteUser,
);

module.exports = router;
