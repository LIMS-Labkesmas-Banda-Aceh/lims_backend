// routes/logRoutes.js
const express = require('express');
const router = express.Router();
const logController = require('../controllers/logController');

// Import middleware autentikasi & otorisasi yang sudah ada
const { authenticate, authorize } = require('../middleware/authMiddleware');

// Pasang proteksi: HANYA role 'admin' yang bisa mengakses
router.get(
    '/login-logs', 
    authenticate, 
    authorize(['admin']), 
    logController.getLoginLogs
);

router.get(
    '/acc-logs', 
    authenticate, 
    authorize(['admin']), 
    logController.getAccLogs
);

module.exports = router;