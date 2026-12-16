const express = require("express");
const router = express.Router();
const ReagenController = require("../controllers/reagenController");
const { authenticate, authorize } = require("../middleware/authMiddleware");

// PUBLIC ROUTES
router.get("/public/items", ReagenController.getPublicItems);
router.post("/public/withdraw", ReagenController.publicWithdrawStock);

// PROTECTED ROUTES (WAJIB LOGIN)
router.use(authenticate);

// Route spesifik harus di atas /:id
router.get("/", ReagenController.getAll);
router.get("/alerts", ReagenController.getAlerts);
router.get("/logs", ReagenController.getLogs);
router.get("/recap", ReagenController.getRecap);
router.get("/:id", ReagenController.getById);

// Tambah, ubah, dan hapus reagen hanya untuk Admin dan BMN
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
