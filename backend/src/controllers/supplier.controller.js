const prisma = require('../lib/prisma');

const isPositiveIntString = (value) =>
    typeof value === 'string' && /^[1-9]\d*$/.test(value) &&
    Number.isSafeInteger(Number(value));

const formatSupplier = (supplier) => ({
    id: supplier.id,
    name: supplier.name,
    contact: supplier.contact,
    address: supplier.address,
    isActive: supplier.isActive
});

const validateSupplierInput = (body) => {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return 'Request body must be a JSON object.';
    }

    const allowedFields = ['name', 'contact', 'address', 'isActive'];
    const unknownFields = Object.keys(body).filter(field => !allowedFields.includes(field));

    if (unknownFields.length > 0) {
        return `Unknown fields: ${unknownFields.join(', ')}.`;
    }

    return null;
};

const getSuppliers = async (req, res, next) => {
    try {
        const {
            isActive,
            q,
            page = '1',
            limit = '20'
        } = req.query;

        if (!/^[1-9]\d*$/.test(page) ||
            !/^[1-9]\d*$/.test(limit) ||
            !Number.isSafeInteger(Number(page)) ||
            !Number.isSafeInteger(Number(limit)) ||
            Number(limit) > 100) {
            return res.status(400).json({
                error: { code: 'INVALID_INPUT', message: 'Invalid page or limit. Limit must be between 1 and 100.' }
            });
        }

        if (isActive !== undefined && isActive !== 'true' && isActive !== 'false') {
            return res.status(400).json({
                error: { code: 'INVALID_INPUT', message: 'isActive must be true or false.' }
            });
        }

        if (q !== undefined && typeof q !== 'string') {
            return res.status(400).json({
                error: { code: 'INVALID_INPUT', message: 'q must be a string.' }
            });
        }

        const where = {};
        if (isActive !== undefined) where.isActive = isActive === 'true';
        if (q && q.trim()) {
            where.OR = [
                { name: { contains: q.trim(), mode: 'insensitive' } },
                { contact: { contains: q.trim(), mode: 'insensitive' } }
            ];
        }

        const pageNumber = Number(page);
        const limitNumber = Number(limit);
        const [suppliers, total] = await Promise.all([
            prisma.supplier.findMany({
                where,
                orderBy: { id: 'asc' },
                skip: (pageNumber - 1) * limitNumber,
                take: limitNumber
            }),
            prisma.supplier.count({ where })
        ]);

        return res.status(200).json({
            data: suppliers.map(formatSupplier),
            meta: { page: pageNumber, limit: limitNumber, total }
        });
    } catch (error) {
        next(error);
    }
};

const getSupplierById = async (req, res, next) => {
    try {
        const { id } = req.params;

        if (!isPositiveIntString(id)) {
            return res.status(400).json({
                error: { code: 'INVALID_INPUT', message: 'Supplier id must be a positive integer.' }
            });
        }

        const supplier = await prisma.supplier.findUnique({
            where: { id: Number(id) }
        });

        if (!supplier) {
            return res.status(404).json({
                error: { code: 'NOT_FOUND', message: 'Supplier not found.' }
            });
        }

        return res.status(200).json({ data: formatSupplier(supplier) });
    } catch (error) {
        next(error);
    }
};

const createSupplier = async (req, res, next) => {
    try {
        const validationError = validateSupplierInput(req.body);
        if (validationError) {
            return res.status(400).json({
                error: { code: 'INVALID_INPUT', message: validationError }
            });
        }

        const { name, contact, address, isActive } = req.body;

        if (typeof name !== 'string' || name.trim().length === 0 || name.trim().length > 150) {
            return res.status(400).json({
                error: { code: 'INVALID_INPUT', message: 'name must be a non-empty string with at most 150 characters.' }
            });
        }

        if (typeof contact !== 'string' || contact.trim().length === 0 || contact.trim().length > 200) {
            return res.status(400).json({
                error: { code: 'INVALID_INPUT', message: 'contact must be a non-empty string with at most 200 characters.' }
            });
        }

        if (address !== undefined &&
            (address !== null && (typeof address !== 'string' || address.length > 0 && address.trim().length === 0))) {
            return res.status(400).json({
                error: { code: 'INVALID_INPUT', message: 'address must be null or a string.' }
            });
        }

        if (address !== undefined && address !== null && address.length > 500) {
            return res.status(400).json({
                error: { code: 'INVALID_INPUT', message: 'address must not exceed 500 characters.' }
            });
        }

        if (isActive !== undefined && typeof isActive !== 'boolean') {
            return res.status(400).json({
                error: { code: 'INVALID_INPUT', message: 'isActive must be a boolean.' }
            });
        }

        const supplier = await prisma.supplier.create({
            data: {
                name: name.trim(),
                contact: contact.trim(),
                address: address === undefined || address === null ? address : address.trim(),
                isActive: isActive !== undefined ? isActive : true
            }
        });

        return res.status(201).json({ data: formatSupplier(supplier) });
    } catch (error) {
        next(error);
    }
};

const updateSupplier = async (req, res, next) => {
    try {
        const { id } = req.params;

        if (!isPositiveIntString(id)) {
            return res.status(400).json({
                error: { code: 'INVALID_INPUT', message: 'Supplier id must be a positive integer.' }
            });
        }

        const validationError = validateSupplierInput(req.body);
        if (validationError) {
            return res.status(400).json({
                error: { code: 'INVALID_INPUT', message: validationError }
            });
        }

        if (Object.keys(req.body).length === 0) {
            return res.status(400).json({
                error: { code: 'INVALID_INPUT', message: 'At least one field is required.' }
            });
        }

        const existing = await prisma.supplier.findUnique({
            where: { id: Number(id) },
            select: { id: true }
        });

        if (!existing) {
            return res.status(404).json({
                error: { code: 'NOT_FOUND', message: 'Supplier not found.' }
            });
        }

        const data = {};
        if (req.body.name !== undefined) {
            if (typeof req.body.name !== 'string' ||
                req.body.name.trim().length === 0 ||
                req.body.name.trim().length > 150) {
                return res.status(400).json({
                    error: { code: 'INVALID_INPUT', message: 'name must be a non-empty string with at most 150 characters.' }
                });
            }
            data.name = req.body.name.trim();
        }

        if (req.body.contact !== undefined) {
            if (typeof req.body.contact !== 'string' ||
                req.body.contact.trim().length === 0 ||
                req.body.contact.trim().length > 200) {
                return res.status(400).json({
                    error: { code: 'INVALID_INPUT', message: 'contact must be a non-empty string with at most 200 characters.' }
                });
            }
            data.contact = req.body.contact.trim();
        }

        if (req.body.address !== undefined) {
            if (req.body.address !== null &&
                (typeof req.body.address !== 'string')) {
                return res.status(400).json({
                    error: { code: 'INVALID_INPUT', message: 'address must be null or a string.' }
                });
            }
            if (req.body.address !== null && req.body.address.length > 500) {
                return res.status(400).json({
                    error: { code: 'INVALID_INPUT', message: 'address must not exceed 500 characters.' }
                });
            }
            data.address = req.body.address === null ? null : req.body.address.trim();
        }

        if (req.body.isActive !== undefined) {
            if (typeof req.body.isActive !== 'boolean') {
                return res.status(400).json({
                    error: { code: 'INVALID_INPUT', message: 'isActive must be a boolean.' }
                });
            }
            data.isActive = req.body.isActive;
        }

        const supplier = await prisma.supplier.update({
            where: { id: existing.id },
            data
        });

        return res.status(200).json({ data: formatSupplier(supplier) });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    getSuppliers,
    getSupplierById,
    createSupplier,
    updateSupplier
};
