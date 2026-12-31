// Import Express
const express = require('express');

// Create an Express router
const router = express.Router();

// Import item controller
const itemController = require('../controllers/item.controller');

// Import authentication middleware
const authMiddleware = require('../middlewares/auth.middleware');

// GET /items
router.get('/', authMiddleware.requireAuth, itemController.getItems);

// Get all batches belonging to a specific item
router.get('/:id/batches', authMiddleware.requireAuth, itemController.getItemBatches);

// GET /items/:id
router.get('/:id', authMiddleware.requireAuth, itemController.getItemById);

// POST /items
router.post('/', authMiddleware.requireAuth, authMiddleware.requireOwner, itemController.createItem);

// PATCH /items/:id
router.patch('/:id',authMiddleware.requireAuth,authMiddleware.requireOwner, itemController.updateItem);

// Export item routes
module.exports = router;