const express = require("express");
const router = express.Router();
const ReagenController = require("../controllers/reagenController");
const { authenticate, authorize } = require("../middleware/authMiddleware");

router.use(authenticate);

router.get("/", ReagenController.getAll);
router.get("/alerts", ReagenController.getAlerts);
router.get("/logs", ReagenController.getLogs);
router.get("/:id", ReagenController.getById);

// Tambah, ubah, dan hapus reagen hanya untuk Admin, Lab, atau Manajemen
router.post(
  "/",
  authorize(["admin", "lab", "manajemen"]),
  ReagenController.create,
);
router.put(
  "/:id",
  authorize(["admin", "lab", "manajemen"]),
  ReagenController.update,
);
router.post(
  "/:id/stock-in",
  authorize(["admin", "lab", "manajemen"]),
  ReagenController.addStock,
);
router.post(
  "/:id/adjust",
  authorize(["admin", "lab", "manajemen"]),
  ReagenController.adjustStock,
);
router.delete(
  "/:id",
  authorize(["admin", "manajemen"]),
  ReagenController.delete,
);

module.exports = router;
