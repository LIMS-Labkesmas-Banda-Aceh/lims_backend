
const express = require("express");
const router = express.Router();
const controller = require("../controllers/masterController");
const { authenticate, authorize } = require("../middleware/authMiddleware");

router.get(
  "/parameters/list",
  authenticate,
  controller.getAvailableParameters,
);

// --- RUTE INSTALASI ---
router.get("/instalasi", authenticate, controller.getAllInstalasi);
router.post(
  "/instalasi",
  authenticate,
  authorize(["admin", "input", "lab", "validator", "manajemen", "kasir"]),
  controller.createInstalasi,
);
router.put(
  "/instalasi/:id",
  authenticate,
  authorize(["admin", "input", "lab", "validator", "manajemen", "kasir"]),
  controller.updateInstalasi,
);
router.delete(
  "/instalasi/:id",
  authenticate,
  authorize(["admin", "input", "lab", "validator", "manajemen", "kasir"]), 
  controller.deleteInstalasi,
);

// --- RUTE PEMERIKSAAN WITH PARAMETERS ---
router.post(
  "/pemeriksaan/with-parameters",
  authenticate,
  authorize(["admin", "input", "lab", "validator", "manajemen", "kasir"]),
  controller.createPemeriksaanWithParameters,
);
router.put(
  "/pemeriksaan/:id/with-parameters",
  authenticate,
  authorize(["admin", "input", "lab", "validator", "manajemen", "kasir"]),
  controller.updatePemeriksaanWithParameters,
);
router.get(
  "/pemeriksaan/:id/detail",
  authenticate,
  authorize(["admin", "lab", "validator", "manajemen", "kasir"]),
  controller.getPemeriksaanDetail,
);

// --- RUTE PEMERIKSAAN STANDAR ---
router.get("/pemeriksaan", authenticate, controller.getAllPemeriksaan);
router.post(
  "/pemeriksaan",
  authenticate,
  authorize(["admin", "input", "lab", "validator", "manajemen", "kasir"]), 
  controller.createPemeriksaan,
);
router.put(
  "/pemeriksaan/:id",
  authenticate,
  authorize(["admin", "input", "lab", "validator", "manajemen", "kasir"]), 
  controller.updatePemeriksaan,
);
router.delete(
  "/pemeriksaan/:id",
  authenticate,
  authorize(["admin", "input", "lab", "validator", "manajemen", "kasir"]), 
  controller.deletePemeriksaan,
);

module.exports = router;