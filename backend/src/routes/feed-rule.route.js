const express = require('express');
const router = express.Router();

const authMiddleware = require('../middlewares/auth.middleware');
const feedRuleController = require('../controllers/feed-rule.controller');

router.get('/flocks/:id/feed-rules',
    authMiddleware.requireAuth,
    feedRuleController.getFeedRulesByFlock);

router.post('/flocks/:id/feed-rules',
    authMiddleware.requireAuth,
    authMiddleware.requireOwner,
    feedRuleController.createFeedRule);

router.patch('/feed-rules/:id',
    authMiddleware.requireAuth,
    authMiddleware.requireOwner,
    feedRuleController.updateFeedRule);

router.delete('/feed-rules/:id',
    authMiddleware.requireAuth,
    authMiddleware.requireOwner,
    feedRuleController.deleteFeedRule);

module.exports = router;
