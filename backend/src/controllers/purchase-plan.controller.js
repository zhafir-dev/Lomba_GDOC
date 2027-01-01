const prisma = require('../lib/prisma');

const isPositiveIntString = (value) =>
    typeof value === 'string' && /^[1-9]\d*$/.test(value) &&
    Number.isSafeInteger(Number(value));

const isPositiveInt = (value) => Number.isSafeInteger(value) && value > 0;

const decimalPattern = /^\d{1,14}(\.\d{1,3})?$/;

const decimalString = (value) => value === null || value === undefined
    ? null
    : value.toFixed ? value.toFixed(3) : String(value);

const formatPlan = (plan) => ({
    id: plan.id,
    runId: plan.runId,
    itemId: plan.itemId,
    suggestedQty: decimalString(plan.suggestedQty),
    adjustedQty: decimalString(plan.adjustedQty),
    estimatedCost: plan.estimatedCost?.toFixed
        ? plan.estimatedCost.toFixed(2)
        : plan.estimatedCost,
    supplierSnapshot: plan.supplierSnapshot,
    aiReason: plan.aiReason,
    status: plan.status,
    decisionNotes: plan.decisionNotes,
    decidedAt: plan.decidedAt,
    decidedByUserId: plan.decidedByUserId,
    item: plan.item
        ? {
            id: plan.item.id,
            name: plan.item.name,
            category: plan.item.category,
            unit: plan.item.unit,
            isActive: plan.item.isActive
        }
        : undefined,
    run: plan.run
        ? {
            id: plan.run.id,
            status: plan.run.status,
            startedAt: plan.run.startedAt,
            finishedAt: plan.run.finishedAt
        }
        : undefined
});

const validateDecisionBody = (body) => {
    if (body === undefined) return null;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return 'Request body must be a JSON object.';
    }
    const unknownFields = Object.keys(body).filter(field => field !== 'decisionNotes');
    if (unknownFields.length > 0) {
        return `Unknown fields: ${unknownFields.join(', ')}.`;
    }
    if (body.decisionNotes !== undefined &&
        (typeof body.decisionNotes !== 'string' || body.decisionNotes.trim().length === 0)) {
        return 'decisionNotes must be a non-empty string.';
    }
    return null;
};

const createPurchasePlan = async (req, res, next) => {
    try {
        const body = req.body;
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
            return res.status(400).json({
                error: { code: 'INVALID_INPUT', message: 'Request body must be a JSON object.' }
            });
        }

        const unknownFields = Object.keys(body).filter(field => !['runId', 'itemId'].includes(field));
        if (unknownFields.length > 0) {
            return res.status(400).json({
                error: { code: 'INVALID_INPUT', message: `Unknown fields: ${unknownFields.join(', ')}.` }
            });
        }

        if (!isPositiveInt(body.runId) || !isPositiveInt(body.itemId)) {
            return res.status(400).json({
                error: { code: 'INVALID_INPUT', message: 'runId and itemId must be positive integers.' }
            });
        }

        const run = await prisma.analysisRun.findUnique({
            where: { id: body.runId }
        });

        if (!run) {
            return res.status(404).json({
                error: { code: 'NOT_FOUND', message: 'Analysis run not found.' }
            });
        }

        if (run.status !== 'success') {
            return res.status(422).json({
                error: { code: 'INVALID_ANALYSIS_RUN', message: 'Analysis run is not valid for purchase planning.' }
            });
        }

        const snapshot = run.inputSnapshot;
        const forecast = snapshot?.items?.find(item => item.itemId === body.itemId);

        if (!forecast) {
            return res.status(422).json({
                error: { code: 'INVALID_ANALYSIS_RUN', message: 'Analysis run does not contain a forecast for this item.' }
            });
        }

        const item = await prisma.item.findUnique({
            where: { id: body.itemId },
            include: {
                supplier: {
                    select: {
                        id: true,
                        name: true,
                        contact: true,
                        address: true,
                        isActive: true
                    }
                }
            }
        });

        if (!item) {
            return res.status(404).json({
                error: { code: 'NOT_FOUND', message: 'Item not found.' }
            });
        }

        if (!item.isActive) {
            return res.status(422).json({
                error: { code: 'INVALID_INPUT', message: 'Cannot create a purchase plan for an inactive item.' }
            });
        }

        if (!item.supplier || !item.supplier.isActive ||
            item.pricePerUnit === null || item.leadTimeDays === null) {
            return res.status(422).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Item must have an active supplier, price, and lead time.'
                }
            });
        }

        const suggestedQty = Number(forecast.suggestedQty);
        if (!Number.isFinite(suggestedQty) || suggestedQty <= 0) {
            return res.status(422).json({
                error: { code: 'NO_REORDER', message: 'Forecast does not require a purchase.' }
            });
        }

        const estimatedCost = suggestedQty * Number(item.pricePerUnit);
        const plan = await prisma.purchasePlan.create({
            data: {
                runId: run.id,
                itemId: item.id,
                suggestedQty: suggestedQty.toFixed(3),
                estimatedCost: estimatedCost.toFixed(2),
                supplierSnapshot: {
                    id: item.supplier.id,
                    name: item.supplier.name,
                    contact: item.supplier.contact,
                    address: item.supplier.address,
                    pricePerUnit: item.pricePerUnit.toFixed(2),
                    unit: item.unit,
                    leadTimeDays: item.leadTimeDays
                },
                aiReason: forecast.risks.length > 0
                    ? `Deterministic forecast: ${forecast.risks.join(', ')}.`
                    : 'Deterministic forecast requires replenishment.',
                status: 'pending'
            },
            include: {
                item: {
                    select: { id: true, name: true, category: true, unit: true, isActive: true }
                },
                run: {
                    select: { id: true, status: true, startedAt: true, finishedAt: true }
                }
            }
        });

        return res.status(201).json({ data: formatPlan(plan) });
    } catch (error) {
        next(error);
    }
};

const getPurchasePlans = async (req, res, next) => {
    try {
        const page = req.query.page === undefined ? 1 : Number(req.query.page);
        const limit = req.query.limit === undefined ? 20 : Number(req.query.limit);

        if (!Number.isSafeInteger(page) || page < 1 ||
            !Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
            return res.status(400).json({
                error: { code: 'INVALID_INPUT', message: 'Invalid page or limit.' }
            });
        }

        const where = {};
        if (req.query.status !== undefined) {
            if (!['pending', 'approved', 'rejected'].includes(req.query.status)) {
                return res.status(400).json({
                    error: { code: 'INVALID_INPUT', message: 'Invalid purchase plan status.' }
                });
            }
            where.status = req.query.status;
        }

        const [plans, total] = await Promise.all([
            prisma.purchasePlan.findMany({
                where,
                orderBy: { id: 'desc' },
                skip: (page - 1) * limit,
                take: limit,
                include: {
                    item: {
                        select: { id: true, name: true, category: true, unit: true, isActive: true }
                    },
                    run: {
                        select: { id: true, status: true, startedAt: true, finishedAt: true }
                    }
                }
            }),
            prisma.purchasePlan.count({ where })
        ]);

        return res.status(200).json({
            data: plans.map(formatPlan),
            meta: { page, limit, total }
        });
    } catch (error) {
        next(error);
    }
};

const getPurchasePlanById = async (req, res, next) => {
    try {
        const { id } = req.params;
        if (!isPositiveIntString(id)) {
            return res.status(400).json({
                error: { code: 'INVALID_INPUT', message: 'Purchase plan id must be a positive integer.' }
            });
        }

        const plan = await prisma.purchasePlan.findUnique({
            where: { id: Number(id) },
            include: {
                item: {
                    select: { id: true, name: true, category: true, unit: true, isActive: true }
                },
                run: {
                    select: { id: true, status: true, startedAt: true, finishedAt: true }
                }
            }
        });

        if (!plan) {
            return res.status(404).json({
                error: { code: 'NOT_FOUND', message: 'Purchase plan not found.' }
            });
        }

        return res.status(200).json({ data: formatPlan(plan) });
    } catch (error) {
        next(error);
    }
};

const updatePurchasePlan = async (req, res, next) => {
    try {
        const { id } = req.params;
        if (!isPositiveIntString(id)) {
            return res.status(400).json({
                error: { code: 'INVALID_INPUT', message: 'Purchase plan id must be a positive integer.' }
            });
        }

        const body = req.body;
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
            return res.status(400).json({
                error: { code: 'INVALID_INPUT', message: 'Request body must be a JSON object.' }
            });
        }

        const unknownFields = Object.keys(body).filter(field => field !== 'adjustedQty');
        if (unknownFields.length > 0) {
            return res.status(400).json({
                error: { code: 'INVALID_INPUT', message: `Unknown fields: ${unknownFields.join(', ')}.` }
            });
        }

        if (typeof body.adjustedQty !== 'string' ||
            !decimalPattern.test(body.adjustedQty) ||
            Number(body.adjustedQty) <= 0) {
            return res.status(400).json({
                error: { code: 'INVALID_INPUT', message: 'adjustedQty must be a positive decimal with up to 3 decimal places.' }
            });
        }

        const existing = await prisma.purchasePlan.findUnique({
            where: { id: Number(id) },
            include: { item: true }
        });

        if (!existing) {
            return res.status(404).json({
                error: { code: 'NOT_FOUND', message: 'Purchase plan not found.' }
            });
        }

        if (existing.status !== 'pending') {
            return res.status(409).json({
                error: { code: 'INVALID_STATE', message: 'Only pending purchase plans can be adjusted.' }
            });
        }

        const plan = await prisma.purchasePlan.update({
            where: { id: existing.id },
            data: {
                adjustedQty: body.adjustedQty,
                estimatedCost: (
                    Number(body.adjustedQty) *
                    Number(existing.supplierSnapshot.pricePerUnit)
                ).toFixed(2)
            },
            include: {
                item: {
                    select: { id: true, name: true, category: true, unit: true, isActive: true }
                },
                run: {
                    select: { id: true, status: true, startedAt: true, finishedAt: true }
                }
            }
        });

        return res.status(200).json({ data: formatPlan(plan) });
    } catch (error) {
        next(error);
    }
};

const decidePurchasePlan = async (req, res, next, decision) => {
    try {
        const { id } = req.params;
        if (!isPositiveIntString(id)) {
            return res.status(400).json({
                error: { code: 'INVALID_INPUT', message: 'Purchase plan id must be a positive integer.' }
            });
        }

        const validationError = validateDecisionBody(req.body);
        if (validationError) {
            return res.status(400).json({
                error: { code: 'INVALID_INPUT', message: validationError }
            });
        }

        const existing = await prisma.purchasePlan.findUnique({
            where: { id: Number(id) },
            select: { id: true, status: true }
        });

        if (!existing) {
            return res.status(404).json({
                error: { code: 'NOT_FOUND', message: 'Purchase plan not found.' }
            });
        }

        if (existing.status !== 'pending') {
            return res.status(409).json({
                error: { code: 'INVALID_STATE', message: 'Only pending purchase plans can be decided.' }
            });
        }

        const plan = await prisma.purchasePlan.update({
            where: { id: existing.id },
            data: {
                status: decision,
                decidedAt: new Date(),
                decidedByUserId: req.authUser.id,
                decisionNotes: req.body?.decisionNotes?.trim() || null
            },
            include: {
                item: {
                    select: { id: true, name: true, category: true, unit: true, isActive: true }
                },
                run: {
                    select: { id: true, status: true, startedAt: true, finishedAt: true }
                }
            }
        });

        return res.status(200).json({ data: formatPlan(plan) });
    } catch (error) {
        next(error);
    }
};

const approvePurchasePlan = (req, res, next) =>
    decidePurchasePlan(req, res, next, 'approved');

const rejectPurchasePlan = (req, res, next) =>
    decidePurchasePlan(req, res, next, 'rejected');

module.exports = {
    createPurchasePlan,
    getPurchasePlans,
    getPurchasePlanById,
    updatePurchasePlan,
    approvePurchasePlan,
    rejectPurchasePlan
};
