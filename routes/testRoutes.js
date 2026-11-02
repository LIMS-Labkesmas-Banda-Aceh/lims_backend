// routes/testRoutes.js
const express = require("express");
const router = express.Router();
const testController = require("../controllers/testController");
const { authenticate, authorize } = require("../middleware/authMiddleware");

// Get tests for registration
router.get(
  "/registrations/:registrationId/tests",
  authenticate,
  authorize(["lab", "admin", "validator", "manajemen"]),
  testController.getTestsForRegistration,
);

// Update test result (General update)
router.put(
  "/tests/:testId",
  authenticate,
  authorize(["validator", "lab", "admin"]),
  testController.updateTest,
);

// Update test result (Specific endpoint for frontend)
router.put(
  "/tests/:testId/result",
  authenticate,
  authorize(["validator", "lab", "admin"]),
  testController.updateTestResult,
);

// Validate test (Validator & Admin)
router.put(
  "/tests/:testId/validate",
  authenticate,
  authorize(["validator", "admin"]),
  testController.validateTest,
);

// Create test
router.post(
  "/registrations/:registrationId/tests",
  authenticate,
  authorize(["lab", "admin"]),
  testController.createTest,
);

// Delete test
router.delete(
  "/tests/:testId",
  authenticate,
  authorize(["lab", "admin"]),
  testController.deleteTest,
);

module.exports = router;
