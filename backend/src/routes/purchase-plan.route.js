const express = require('express');
const router = express.Router();

const authMiddleware = require('../middlewares/auth.middleware');
const controller = require('../controllers/purchase-plan.controller');

router.post('/',
    authMiddleware.requireAuth,
    controller.createPurchasePlan);

router.get('/',
    authMiddleware.requireAuth,
    controller.getPurchasePlans);

router.get('/:id',
    authMiddleware.requireAuth,
    controller.getPurchasePlanById);

router.patch('/:id',
    authMiddleware.requireAuth,
    controller.updatePurchasePlan);

router.post('/:id/approve',
    authMiddleware.requireAuth,
    authMiddleware.requireOwner,
    controller.approvePurchasePlan);

router.post('/:id/reject',
    authMiddleware.requireAuth,
    authMiddleware.requireOwner,
    controller.rejectPurchasePlan);

module.exports = router;
