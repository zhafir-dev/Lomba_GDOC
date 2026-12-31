// Import Express
const express = require('express');

// Create an Express router
const router = express.Router();

// Import user controller
const userController = require('../controllers/user.controller');

// Import authentication middleware
const authMiddleware = require('../middlewares/auth.middleware');

// POST /users
router.post('/', authMiddleware.requireAuth, authMiddleware.requireOwner, userController.createUser);

// GET /users
router.get('/', authMiddleware.requireAuth, authMiddleware.requireOwner, userController.getUsers);

// PATCH /users/:id
router.patch('/:id', authMiddleware.requireAuth, authMiddleware.requireOwner, userController.updateUser);

// Export router
module.exports = router;
