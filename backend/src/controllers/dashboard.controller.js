// Import Prisma database connection
const prisma = require('../lib/prisma');

const NEAR_EXPIRY_DAYS = 7;
const SCALE = 1000n;

// Konversi string/Decimal/number ke milli-unit BigInt (presisi 3 desimal)
const toMilli = (value) => {
    const str = value === null || value === undefined ? '0' : String(value);
    const trimmed = str.trim();
    const negative = trimmed.startsWith('-');
    const unsigned = negative ? trimmed.slice(1) : trimmed;
    const [wholePart = '0', fracPart = ''] = unsigned.split('.');
    const paddedFrac = (fracPart + '000').slice(0, 3);
    const result = BigInt(wholePart || '0') * SCALE + BigInt(paddedFrac || '0');
    return negative ? -result : result;
};

// Format milli-unit BigInt ke string 3 desimal
const formatMilli = (milli) => {
    const negative = milli < 0n;
    const abs = negative ? -milli : milli;
    const whole = abs / SCALE;
    const frac = (abs % SCALE).toString().padStart(3, '0');
    return `${negative ? '-' : ''}${whole.toString()}.${frac}`;
};

// Tanggal operasional YYYY-MM-DD (Asia/Jakarta)
const getOperationalDate = () => {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Jakarta',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).formatToParts(new Date());

    const values = {};
    for (const part of parts) {
        values[part.type] = part.value;
    }

    return `${values.year}-${values.month}-${values.day}`;
};

const toDateString = (date) => date.toISOString().slice(0, 10);

const diffDaysUtc = (fromStr, toStr) => {
    const fromMs = new Date(`${fromStr}T00:00:00.000Z`).getTime();
    const toMs = new Date(`${toStr}T00:00:00.000Z`).getTime();
    return Math.floor((toMs - fromMs) / (24 * 60 * 60 * 1000));
};

// GET /dashboard
const getDashboard = async (req, res, next) => {
    try {
        const todayStr = getOperationalDate();
        const category = req.query.category;

        if (category !== undefined &&
            !['feed', 'vitamin', 'medication', 'disinfectant', 'equipment'].includes(category)) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Invalid item category.'
                }
            });
        }

        const [activeFlocksCount, items, activeBatches, recentMovements] = await Promise.all([
            prisma.flock.count({
                where: { isActive: true }
            }),
            prisma.item.findMany({
                where: {
                    isActive: true,
                    ...(category ? { category } : {})
                },
                orderBy: { id: 'asc' },
                select: {
                    id: true,
                    name: true,
                    category: true,
                    unit: true,
                    minStockAlert: true,
                    expiryRequired: true
                }
            }),
            prisma.batch.findMany({
                where: {
                    remainingQty: { gt: 0 },
                    item: {
                        isActive: true,
                        ...(category ? { category } : {})
                    }
                },
                orderBy: [
                    { expiryDate: 'asc' },
                    { arrivalDate: 'asc' },
                    { id: 'asc' }
                ],
                include: {
                    item: {
                        select: {
                            id: true,
                            name: true,
                            category: true,
                            unit: true,
                            isActive: true
                        }
                    }
                }
            }),
            prisma.stockMovement.findMany({
                take: 10,
                orderBy: { movementDate: 'desc' },
                select: {
                    id: true,
                    type: true,
                    quantity: true,
                    movementDate: true,
                    batchId: true,
                    flockId: true
                }
            })
        ]);

        const itemStockMap = new Map();
        for (const item of items) {
            itemStockMap.set(item.id, {
                physicalMilli: 0n,
                usableMilli: 0n,
                heldMilli: 0n,
                expiredMilli: 0n
            });
        }

        let totalPhysicalMilli = 0n;
        let totalUsableMilli = 0n;
        const nearExpiryAlerts = [];
        const expiredBatches = [];
        const heldBatches = activeBatches.filter(batch => batch.state === 'held');

        for (const batch of activeBatches) {
            const remMilli = toMilli(batch.remainingQty);
            const expiryStr = batch.expiryDate ? toDateString(batch.expiryDate) : null;
            const daysLeft = expiryStr ? diffDaysUtc(todayStr, expiryStr) : null;
            const isExpired = daysLeft !== null && daysLeft < 0;
            const isUsable = batch.state === 'available' && !isExpired;

            if (batch.item.isActive) {
                totalPhysicalMilli += remMilli;
                if (isUsable) {
                    totalUsableMilli += remMilli;
                }
            }

            const bucket = itemStockMap.get(batch.itemId);
            if (bucket) {
                bucket.physicalMilli += remMilli;
                if (batch.state === 'held') {
                    bucket.heldMilli += remMilli;
                } else if (isExpired) {
                    bucket.expiredMilli += remMilli;
                } else {
                    bucket.usableMilli += remMilli;
                }
            }

            if (expiryStr && batch.state === 'available') {
                if (isExpired) {
                    expiredBatches.push({
                        batchId: batch.id,
                        batchCode: batch.batchCode,
                        itemId: batch.itemId,
                        itemName: batch.item.name,
                        unit: batch.item.unit,
                        remainingQty: formatMilli(remMilli),
                        expiryDate: expiryStr,
                        daysRemaining: daysLeft
                    });
                } else if (daysLeft <= NEAR_EXPIRY_DAYS) {
                    nearExpiryAlerts.push({
                        code: 'NEAR_EXPIRY',
                        batchId: batch.id,
                        batchCode: batch.batchCode,
                        itemId: batch.itemId,
                        itemName: batch.item.name,
                        unit: batch.item.unit,
                        remainingQty: formatMilli(remMilli),
                        expiryDate: expiryStr,
                        daysRemaining: daysLeft
                    });
                }
            }
        }

        const lowStockAlerts = [];
        for (const item of items) {
            const minMilli = toMilli(item.minStockAlert);
            const bucket = itemStockMap.get(item.id) || {
                physicalMilli: 0n,
                usableMilli: 0n
            };

            if (bucket.usableMilli <= minMilli) {
                lowStockAlerts.push({
                    code: 'LOW_STOCK',
                    itemId: item.id,
                    itemName: item.name,
                    category: item.category,
                    unit: item.unit,
                    usableQty: formatMilli(bucket.usableMilli),
                    physicalQty: formatMilli(bucket.physicalMilli),
                    minStockAlert: formatMilli(minMilli)
                });
            }
        }

        const alerts = [
            ...lowStockAlerts,
            ...nearExpiryAlerts,
            ...expiredBatches
        ];

        const pendingPlans = await prisma.purchasePlan.count({
            where: { status: 'pending' }
        });

        const stalePlans = await prisma.purchasePlan.findMany({
            where: { status: 'pending' },
            select: { id: true, runId: true, itemId: true }
        });
        const staleAlerts = [];

        for (const plan of stalePlans) {
            const run = await prisma.analysisRun.findUnique({
                where: { id: plan.runId },
                select: { aiSummaryLog: true }
            });
            if (!run?.aiSummaryLog?.fingerprint) {
                staleAlerts.push({
                    code: 'STALE_ANALYSIS',
                    planId: plan.id,
                    itemId: plan.itemId
                });
            }

            const forecastAlerts = await prisma.analysisRun.findMany({
                where: { status: 'success' },
                orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
                take: 10,
                select: {
                    id: true,
                    startedAt: true,
                    inputSnapshot: true,
                    aiSummaryLog: true
                }
            });

            const latestRunByItem = new Map();
            for (const run of forecastAlerts) {
                const itemId = run.inputSnapshot?.itemId;
                if (itemId && !latestRunByItem.has(itemId)) {
                    latestRunByItem.set(itemId, run);
                }
            }

            for (const [itemId, run] of latestRunByItem) {
                const item = items.find(candidate => candidate.id === itemId);
                if (!item) continue;
                staleAlerts.push({
                    code: 'FORECAST_EVIDENCE',
                    itemId,
                    itemName: item.name,
                    analysisRunId: run.id,
                    asOfDate: run.startedAt,
                    outcome: run.aiSummaryLog?.outcome || null
                });
            }
        }

        return res.status(200).json({
            data: {
                asOfDate: todayStr,
                summary: {
                    activeItems: items.length,
                    activeFlocks: activeFlocksCount,
                    lowStockItems: lowStockAlerts.length,
                    nearExpiryBatches: nearExpiryAlerts.length,
                    expiredBatches: expiredBatches.length,
                    heldBatches: heldBatches.length,
                    pendingPlans
                },
                alerts: [...alerts, ...staleAlerts],
                recentMovements: recentMovements.map((m) => ({
                    id: m.id,
                    type: m.type,
                    quantity: formatMilli(toMilli(m.quantity)),
                    movementDate: m.movementDate,
                    batchId: m.batchId,
                    flockId: m.flockId
                }))
            }
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    getDashboard
};