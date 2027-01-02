const prisma = require('../lib/prisma');
const { buildItemForecast } = require('../lib/forecast');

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
    effectiveStatus: plan.effectiveStatus ||
        (plan.status === 'pending' ? 'pending' : plan.status),
    staleReasons: plan.staleReasons || [],
    decisionNotes: plan.decisionNotes,
    decidedAt: plan.decidedAt,
    decidedByUserId: plan.decidedByUserId,
    replayed: plan.replayed === true ? true : undefined,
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

const withFreshness = async (plan) => {
    if (plan.status !== 'pending') {
        return formatPlan(plan);
    }

    const run = await prisma.analysisRun.findUnique({
        where: { id: plan.runId }
    });
    if (!run) {
        return formatPlan({
            ...plan,
            effectiveStatus: 'stale',
            staleReasons: ['Analysis run not found']
        });
    }

    const currentForecast = await buildItemForecast(
        plan.itemId,
        run.inputSnapshot?.coverageDays || 3
    );
    const stale = run.aiSummaryLog?.fingerprint &&
        currentForecast?.fingerprint !== run.aiSummaryLog.fingerprint;

    return formatPlan({
        ...plan,
        effectiveStatus: stale ? 'stale' : 'pending',
        staleReasons: stale ? ['Source data changed since analysis'] : []
    });
};

const validateDecisionBody = (body) => {
    if (body === undefined) return null;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return 'Request body must be a JSON object.';
    }
    const unknownFields = Object.keys(body).filter(
        field => !['decisionNotes', 'reason'].includes(field)
    );
    if (unknownFields.length > 0) {
        return `Unknown fields: ${unknownFields.join(', ')}.`;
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

        const unknownFields = Object.keys(body).filter(field => field !== 'runId');
        if (unknownFields.length > 0) {
            return res.status(400).json({
                error: { code: 'INVALID_INPUT', message: `Unknown fields: ${unknownFields.join(', ')}.` }
            });
        }

        if (!isPositiveInt(body.runId)) {
            return res.status(400).json({
                error: { code: 'INVALID_INPUT', message: 'runId must be a positive integer.' }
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
        const itemId = snapshot?.itemId;
        const forecast = itemId ? await buildItemForecast(
            itemId,
            snapshot.coverageDays || 3
        ) : null;

        if (!itemId || !forecast) {
            return res.status(422).json({
                error: { code: 'INVALID_ANALYSIS_RUN', message: 'Analysis run does not contain a valid item forecast.' }
            });
        }

        const runFingerprint = run.aiSummaryLog?.fingerprint;
        if (runFingerprint && forecast.fingerprint !== runFingerprint) {
            return res.status(409).json({
                error: {
                    code: 'STALE_ANALYSIS',
                    message: 'Analysis run is stale.',
                    details: { runId: run.id }
                }
            });
        }

        if (run.aiSummaryLog?.outcome !== 'recommend_purchase') {
            return res.status(422).json({
                error: { code: 'INVALID_ANALYSIS_RUN', message: 'Analysis run does not recommend a purchase.' }
            });
        }

        const item = await prisma.item.findUnique({
            where: { id: itemId },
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

        const suggestedQty = Number(forecast.snapshot.suggestedQty);
        if (!Number.isFinite(suggestedQty) || suggestedQty <= 0) {
            return res.status(422).json({
                error: { code: 'NO_REORDER', message: 'Forecast does not require a purchase.' }
            });
        }

        const estimatedCost = suggestedQty * Number(item.pricePerUnit);
        const plan = await prisma.$transaction(async (tx) => {
            await tx.$executeRaw`
                SELECT pg_advisory_xact_lock(hashtextextended(${`purchase-plan:${item.id}`}, 0))
            `;

            const activePlan = await tx.purchasePlan.findFirst({
                where: {
                    itemId: item.id,
                    status: 'pending'
                },
                orderBy: { id: 'asc' }
            });

            if (activePlan) {
                if (activePlan.runId === run.id) {
                    const replay = await tx.purchasePlan.findUnique({
                        where: { id: activePlan.id },
                        include: {
                            item: {
                                select: { id: true, name: true, category: true, unit: true, isActive: true }
                            },
                            run: {
                                select: { id: true, status: true, startedAt: true, finishedAt: true }
                            }
                        }
                    });
                    replay.replayed = true;
                    return replay;
                }
                throw Object.assign(new Error('An active pending purchase plan already exists for this item.'), {
                    statusCode: 409,
                    code: 'ACTIVE_PLAN_EXISTS'
                });
            }

            return tx.purchasePlan.create({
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
                    aiReason: forecast.snapshot.risks.length > 0
                        ? `Deterministic forecast: ${forecast.snapshot.risks.join(', ')}.`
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
        });

        return res.status(plan.replayed ? 200 : 201).json({
            data: await withFreshness(plan)
        });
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
        if (req.query.itemId !== undefined) {
            if (!isPositiveIntString(req.query.itemId)) {
                return res.status(400).json({
                    error: { code: 'INVALID_INPUT', message: 'itemId must be a positive integer.' }
                });
            }
            where.itemId = Number(req.query.itemId);
        }
        if (req.query.runId !== undefined) {
            if (!isPositiveIntString(req.query.runId)) {
                return res.status(400).json({
                    error: { code: 'INVALID_INPUT', message: 'runId must be a positive integer.' }
                });
            }
            where.runId = Number(req.query.runId);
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

        const formattedPlans = await Promise.all(plans.map(withFreshness));
        return res.status(200).json({
            data: formattedPlans,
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

        return res.status(200).json({ data: await withFreshness(plan) });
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

        const unknownFields = Object.keys(body).filter(
            field => !['adjustedQty', 'decisionNotes'].includes(field)
        );
        if (unknownFields.length > 0) {
            return res.status(400).json({
                error: { code: 'INVALID_INPUT', message: `Unknown fields: ${unknownFields.join(', ')}.` }
            });
        }

        if (body.adjustedQty !== undefined &&
            body.adjustedQty !== null &&
            (typeof body.adjustedQty !== 'string' ||
                !decimalPattern.test(body.adjustedQty) ||
                Number(body.adjustedQty) <= 0)) {
            return res.status(400).json({
                error: { code: 'INVALID_INPUT', message: 'adjustedQty must be a positive decimal with up to 3 decimal places.' }
            });
        }

        if (body.adjustedQty === null) {
            body.adjustedQty = null;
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

        const adjustedQtyChanged = body.adjustedQty !== undefined &&
            body.adjustedQty !== (existing.adjustedQty?.toFixed(3) ?? null);
        if (adjustedQtyChanged &&
            (typeof body.decisionNotes !== 'string' ||
                body.decisionNotes.trim().length === 0)) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'decisionNotes is required when adjustedQty changes.'
                }
            });
        }

        const run = await prisma.analysisRun.findUnique({
            where: { id: existing.runId }
        });
        if (!run) {
            return res.status(409).json({
                error: {
                    code: 'STALE_ANALYSIS',
                    message: 'Analysis run no longer exists.',
                    details: { runId: existing.runId }
                }
            });
        }
        const currentForecast = await buildItemForecast(existing.itemId, run.inputSnapshot.coverageDays || 3);
        if (run.aiSummaryLog?.fingerprint &&
            currentForecast?.fingerprint !== run.aiSummaryLog.fingerprint) {
            return res.status(409).json({
                error: {
                    code: 'STALE_ANALYSIS',
                    message: 'Purchase plan is stale.',
                    details: { runId: existing.runId }
                }
            });
        }

        const effectiveAdjustedQty = body.adjustedQty === undefined
            ? (existing.adjustedQty ?? existing.suggestedQty)
            : body.adjustedQty === null
                ? existing.suggestedQty
                : body.adjustedQty;

        const plan = await prisma.$transaction(async (tx) => {
            await tx.$executeRaw`
                SELECT pg_advisory_xact_lock(hashtextextended(${`purchase-plan:${existing.itemId}`}, 0))
            `;
            const current = await tx.purchasePlan.findUnique({
                where: { id: existing.id },
                select: { id: true, status: true }
            });
            if (!current || current.status !== 'pending') {
                throw Object.assign(new Error('Only pending purchase plans can be adjusted.'), {
                    statusCode: 409,
                    code: 'INVALID_STATE'
                });
            }

            return tx.purchasePlan.update({
                where: { id: existing.id },
                data: {
                    adjustedQty: body.adjustedQty,
                    estimatedCost: (
                        Number(effectiveAdjustedQty) *
                        Number(existing.supplierSnapshot.pricePerUnit)
                    ).toFixed(2),
                    decisionNotes: body.decisionNotes?.trim() ?? existing.decisionNotes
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

        if (decision === 'rejected' &&
            (typeof req.body?.reason !== 'string' ||
                req.body.reason.trim().length === 0)) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'reason is required when rejecting a purchase plan.'
                }
            });
        }

        const plan = await prisma.$transaction(async (tx) => {
            await tx.$executeRaw`
                SELECT pg_advisory_xact_lock(hashtextextended(${`purchase-plan:${id}`}, 0))
            `;
            const existing = await tx.purchasePlan.findUnique({
                where: { id: Number(id) },
                select: {
                    id: true,
                    status: true,
                    runId: true,
                    itemId: true,
                    decisionNotes: true,
                    decidedByUserId: true
                }
            });

            if (!existing) {
                throw Object.assign(new Error('Purchase plan not found.'), {
                    statusCode: 404,
                    code: 'NOT_FOUND'
                });
            }

            if (existing.status !== 'pending') {
                if (existing.status === decision &&
                    existing.decidedByUserId === req.authUser.id &&
                    (existing.decisionNotes || null) ===
                        ((decision === 'rejected'
                            ? req.body?.reason
                            : req.body?.decisionNotes) || null)) {
                    const replay = await tx.purchasePlan.findUnique({
                        where: { id: existing.id },
                        include: {
                            item: {
                                select: { id: true, name: true, category: true, unit: true, isActive: true }
                            },
                            run: {
                                select: { id: true, status: true, startedAt: true, finishedAt: true }
                            }
                        }
                    });
                    replay.replayed = true;
                    return replay;
                }
                throw Object.assign(new Error('Only pending purchase plans can be decided.'), {
                    statusCode: 409,
                    code: 'INVALID_STATE'
                });
            }

            const run = await tx.analysisRun.findUnique({
                where: { id: existing.runId }
            });
            if (!run) {
                throw Object.assign(new Error('Analysis run no longer exists.'), {
                    statusCode: 409,
                    code: 'STALE_ANALYSIS'
                });
            }

            const currentForecast = await buildItemForecast(
                existing.itemId,
                run.inputSnapshot?.coverageDays || 3
            );
            if (decision === 'approved' &&
                currentForecast?.outcome === 'needs_confirmation') {
                throw Object.assign(new Error('Purchase plan needs confirmation before approval.'), {
                    statusCode: 422,
                    code: 'MISSING_DATA'
                });
            }
            if (decision === 'approved' &&
                run.aiSummaryLog?.fingerprint &&
                currentForecast?.fingerprint !== run.aiSummaryLog.fingerprint) {
                throw Object.assign(new Error('Purchase plan is stale.'), {
                    statusCode: 409,
                    code: 'STALE_ANALYSIS',
                    details: { runId: existing.runId }
                });
            }

            const decisionNotes = decision === 'rejected'
                ? req.body.reason
                : (req.body?.decisionNotes ?? existing.decisionNotes);

            return tx.purchasePlan.update({
                where: { id: existing.id },
                data: {
                    status: decision,
                    decidedAt: new Date(),
                    decidedByUserId: req.authUser.id,
                    decisionNotes: decisionNotes?.trim() || null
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
