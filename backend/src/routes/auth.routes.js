
// Import Express
const express = require('express');

// Import express-rate-limit
const { rateLimit } = require('express-rate-limit');

// Create an Express router
const router = express.Router();

// Import authentication controller
const authController = require('../controllers/auth.controller');

// Import authentication middleware
const authMiddleware = require('../middlewares/auth.middleware');

// Configure login rate limiting (for some reason, ini ditaruh langsung di routes nya, idk why but harusnya di folder middlewares ga sih?)
const loginLimiter = rateLimit({
    // Time window: 15 minutes
    windowMs: 15 * 60 * 1000,

    // Maximum 5 failed login attempts per IP
    limit: 5,

    // Do not count successful login responses
    skipSuccessfulRequests: true,

    // Use standard rate-limit response headers
    standardHeaders: 'draft-8',

    // Disable older X-RateLimit headers
    legacyHeaders: false,

    // Custom response when the limit is exceeded
    handler: (req, res) => {
        return res.status(429).json({
            error: {
                code: 'RATE_LIMITED',
                message: 'Too many login attempts. Please try again later.'
            }
        });
    }
});

// POST /auth/login
router.post('/login', loginLimiter, authController.login);

// GET /auth/me
router.get('/me', authMiddleware.requireAuth, authController.getMe);

// Export router
module.exports = router;
