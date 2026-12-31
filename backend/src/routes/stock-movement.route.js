const express = require('express');
const router = express.Router();

// Import authentication middleware
const authMiddleware = require('../middlewares/auth.middleware');

// Import stock movement controller
const stockMovementController = require('../controllers/stock-movement.controller');

// GET /stock-movements
router.get('/', authMiddleware.requireAuth, stockMovementController.getStockMovements);

// POST /stock-movements/in
router.post('/in', authMiddleware.requireAuth, stockMovementController.recordIncomingStock);

// POST /stock-movements/out
router.post('/out', authMiddleware.requireAuth, stockMovementController.recordOutgoingStock);

// POST /stock-movements/adjust
router.post('/adjust', authMiddleware.requireAuth, authMiddleware.requireOwner, stockMovementController.recordStockAdjustment);

module.exports = router;
