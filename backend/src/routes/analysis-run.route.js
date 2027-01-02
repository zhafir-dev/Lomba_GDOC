const express = require('express');
const router = express.Router();
const { rateLimit } = require('express-rate-limit');

const authMiddleware = require('../middlewares/auth.middleware');
const controller = require('../controllers/analysis-run.controller');

const analysisLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res) => res.status(429).json({
        error: {
            code: 'RATE_LIMITED',
            message: 'Too many analysis requests. Please try again later.'
        }
    })
});

router.post('/',
    authMiddleware.requireAuth,
    analysisLimiter,
    controller.createAnalysisRun);

router.get('/',
    authMiddleware.requireAuth,
    controller.getAnalysisRuns);

router.get('/:id',
    authMiddleware.requireAuth,
    controller.getAnalysisRunById);

module.exports = router;
