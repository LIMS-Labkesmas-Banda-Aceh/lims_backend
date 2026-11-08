// routes/testRoutes.js

const express = require("express");
const router = express.Router();
const testController = require("../controllers/testController");
const { authenticate, authorize } = require("../middleware/authMiddleware");

// 🛠️ Get tests for registration (Tambahkan lab_input & lab_verifikator)
router.get(
  "/registrations/:registrationId/tests",
  authenticate,
  authorize([
    "lab",
    "lab_input", // 👈 Tambahkan ini
    "lab_verifikator", // 👈 Tambahkan ini
    "admin",
    "validator",
    "manajemen",
  ]),
  testController.getTestsForRegistration,
);

// 🛠️ Update test result (General update)
router.put(
  "/tests/:testId",
  authenticate,
  authorize(["validator", "lab", "lab_input", "lab_verifikator", "admin"]),
  testController.updateTest,
);

// 🛠️ Update test result (Specific endpoint for frontend)
router.put(
  "/tests/:testId/result",
  authenticate,
  authorize(["validator", "lab", "lab_input", "lab_verifikator", "admin"]),
  testController.updateTestResult,
);

// 🛠️ Validate test
router.put(
  "/tests/:testId/validate",
  authenticate,
  authorize(["validator", "lab_verifikator", "admin"]),
  testController.validateTest,
);

// Create test
router.post(
  "/registrations/:registrationId/tests",
  authenticate,
  authorize(["lab", "lab_input", "admin"]),
  testController.createTest,
);

// Delete test
router.delete(
  "/tests/:testId",
  authenticate,
  authorize(["lab", "lab_input", "admin"]),
  testController.deleteTest,
);

module.exports = router;
