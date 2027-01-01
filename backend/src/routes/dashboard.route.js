const express = require('express');
const router = express.Router();

const authMiddleware = require('../middlewares/auth.middleware');
const dashboardController = require('../controllers/dashboard.controller');

// GET /dashboard
router.get('/', authMiddleware.requireAuth, dashboardController.getDashboard);

module.exports = router;