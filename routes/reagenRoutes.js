const express = require("express");
const router = express.Router();
const ReagenController = require("../controllers/reagenController");
const { authenticate, authorize } = require("../middleware/authMiddleware");

router.use(authenticate);

router.get("/", ReagenController.getAll);
router.get("/alerts", ReagenController.getAlerts);
router.get("/logs", ReagenController.getLogs);
router.get("/:id", ReagenController.getById);
router.get("/recap", ReagenController.getRecap);

// Tambah, ubah, dan hapus reagen hanya untuk Admin, Lab, atau Manajemen

router.post("/", authorize(["admin", "bmn"]), ReagenController.create);
router.put("/:id", authorize(["admin", "bmn"]), ReagenController.update);
router.post(
  "/:id/stock-in",
  authorize(["admin", "bmn"]),
  ReagenController.addStock,
);
router.post(
  "/:id/withdraw",
  authorize(["admin", "bmn"]),
  ReagenController.withdrawStock,
);
router.post(
  "/:id/adjust",
  authorize(["admin", "bmn"]),
  ReagenController.adjustStock,
);
router.delete("/:id", authorize(["admin", "bmn"]), ReagenController.delete);

module.exports = router;
