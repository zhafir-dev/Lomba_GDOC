const express = require('express');
const router = express.Router();

const authMiddleware = require('../middlewares/auth.middleware');
const supplierController = require('../controllers/supplier.controller');

router.get('/',
    authMiddleware.requireAuth,
    supplierController.getSuppliers);

router.get('/:id',
    authMiddleware.requireAuth,
    supplierController.getSupplierById);

router.post('/',
    authMiddleware.requireAuth,
    authMiddleware.requireOwner,
    supplierController.createSupplier);

router.patch('/:id',
    authMiddleware.requireAuth,
    authMiddleware.requireOwner,
    supplierController.updateSupplier);

module.exports = router;
