const express = require('express');
const router = express.Router();

const authMiddleware = require('../middlewares/auth.middleware');
const flockController = require('../controllers/flock.controller');

// GET /flocks
router.get('/', authMiddleware.requireAuth, flockController.getFlocks);

module.exports = router;
