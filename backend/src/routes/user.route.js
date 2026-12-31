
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

// Export router
module.exports = router;
