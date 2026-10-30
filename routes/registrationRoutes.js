// routes/registrationRoutes.js

const express = require("express");
const router = express.Router();
const controller = require("../controllers/registrationController");
const { authenticate, authorize } = require("../middleware/authMiddleware");
const upload = require("../middleware/uploadMiddleware");
// Pastikan variabel import controller menggunakan huruf kecil di depannya
const registrationController = require("../controllers/registrationController");

// Saat mendaftarkan rute, gunakan nama variabel yang sama:
router.get(
  "/filter-by-parameter",
  authenticate,
  registrationController.getRegistrationsByParameter,
);

// KHUSUS LAB (Data Anonim)
router.get(
  "/lab-queue",
  authenticate,
  authorize(["lab", "admin"]),
  controller.getLabQueue,
);

// Stats untuk dashboard
router.get(
  "/stats",
  authenticate,
  authorize([
    "admin",
    "input",
    "sampler",
    "kasir",
    "lab",
    "validator",
    "manajemen",
  ]),
  controller.getRegistrationStats,
);

router.get(
  "/stats/all-time",
  authenticate,
  authorize([
    "admin",
    "input",
    "sampler",
    "kasir",
    "lab",
    "validator",
    "manajemen",
  ]),
  controller.getAllTimeStats,
);

router.get("/next-sample-seq", authenticate, controller.getNextSampleSeq);

router.get(
  "/check-sample-no/:no_sampel",
  authenticate,
  controller.checkSampleNo,
);

router.get(
  "/finance/dashboard",
  authenticate,
  authorize(["admin", "kasir", "manajemen"]),
  controller.getFinanceDashboard,
);

// Manajemen / Input / Admin (Full Data)
router.get(
  "/",
  authenticate,
  authorize([
    "admin",
    "input",
    "sampler",
    "kasir",
    "lab",
    "validator",
    "manajemen",
  ]),
  controller.getAllRegistrations,
);
router.get(
  "/check-nik/:nik",
  authenticate,
  authorize(["input", "admin", "manajemen"]),
  controller.checkPatientByNik,
);

router.get(
  "/last-invoice",
  authenticate,
  authorize(["admin", "kasir"]),
  controller.getLastInvoice,
);

router.get("/next-rm", authenticate, controller.getNextRm);
router.get(
  "/check-rm/:rm",
  authenticate,
  authorize(["input", "admin", "manajemen"]),
  controller.checkPatientByRm,
);

router.get(
  "/:id",
  authenticate,
  authorize([
    "admin",
    "input",
    "sampler",
    "kasir",
    "lab",
    "validator",
    "manajemen",
  ]),
  controller.getRegistrationById,
);
router.post(
  "/",
  authenticate,
  authorize(["input", "admin"]),
  controller.createRegistration,
);
router.put(
  "/:id",
  authenticate,
  authorize(["input", "admin", "kasir", "manajemen"]),
  controller.updateRegistration,
);
router.delete(
  "/:id",
  authenticate,
  authorize(["admin", "input"]),
  controller.deleteRegistration,
);

router.put(
  "/:id/receive",
  authenticate,
  authorize(["sampler", "admin"]),
  controller.receiveSample,
);

router.put(
  "/:id/start-sampling",
  authenticate,
  authorize(["sampler", "admin"]),
  controller.startSampling,
);

router.put(
  "/:id/send-to-lab",
  authenticate,
  authorize(["sampler", "input", "kasir", "admin"]),
  controller.sendToLab,
);

// --- LAB ACTIONS ---
router.put(
  "/:id/start-process",
  authenticate,
  authorize(["lab", "admin"]),
  controller.startProcessing,
);
router.put(
  "/:id/spesimen",
  authenticate,
  authorize(["lab", "admin"]),
  controller.updateSpesimen,
);

// ---  ACTIONS ---
router.put(
  "/:id/verify",
  authenticate,
  authorize(["", "lab", "admin"]),
  controller.verifyRegistration,
);

// --- VALIDATOR ACTIONS ---
router.put(
  "/:id/finalize",
  authenticate,
  authorize(["validator", "admin"]),
  controller.finalizeRegistration,
);

// Publish Results
router.put(
  "/:id/publish",
  authenticate,
  authorize(["manajemen", "admin"]),
  controller.publishResults,
);

// Kirim WA Manual LHU (Manajemen / Admin)
router.post(
  "/:id/send-wa",
  authenticate,
  authorize(["manajemen", "admin"]),
  controller.sendWahaPdfManual,
);

// Upload Custom LHU (Hasil Lab Uji)
router.post(
  "/:id/upload-lhu",
  authenticate,
  authorize(["manajemen", "admin"]),
  upload.single("file"),
  controller.uploadCustomLHU,
);

router.put(
  "/:id/receive",
  authenticate,
  authorize(["sampler", "admin"]),
  controller.receiveSample,
);

// Hapus Custom LHU
router.delete(
  "/:id/custom-lhu",
  authenticate,
  authorize(["manajemen", "admin"]),
  controller.deleteCustomLHU,
);

module.exports = router;
