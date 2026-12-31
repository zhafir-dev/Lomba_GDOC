const express = require('express');
const router = express.Router();

const authMiddleware = require('../middlewares/auth.middleware');
const flockController = require('../controllers/flock.controller');

// GET /flocks
router.get('/', authMiddleware.requireAuth, flockController.getFlocks);

// GET /flocks/:id
router.get('/:id', authMiddleware.requireAuth, flockController.getFlockById);

// POST /flocks
router.post('/', authMiddleware.requireAuth, authMiddleware.requireOwner, flockController.createFlock);

// PATCH /flocks/:id
router.patch('/:id', authMiddleware.requireAuth, authMiddleware.requireOwner, flockController.updateFlock);


module.exports = router;
