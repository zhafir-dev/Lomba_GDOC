
const express = require('express');
const router = express.Router();

// Import authentication middleware
const authMiddleware = require('../middlewares/auth.middleware');

// Import batch controller
const batchController = require('../controllers/batch.controller');

// PATCH /batches/:id/state
router.patch('/:id/state',authMiddleware.requireAuth ,authMiddleware.requireOwner ,batchController.updateBatchState);

module.exports = router;
