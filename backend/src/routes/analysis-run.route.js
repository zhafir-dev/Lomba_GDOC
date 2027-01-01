const express = require('express');
const router = express.Router();

const authMiddleware = require('../middlewares/auth.middleware');
const controller = require('../controllers/analysis-run.controller');

router.post('/',
    authMiddleware.requireAuth,
    controller.createAnalysisRun);

router.get('/',
    authMiddleware.requireAuth,
    controller.getAnalysisRuns);

router.get('/:id',
    authMiddleware.requireAuth,
    controller.getAnalysisRunById);

module.exports = router;
