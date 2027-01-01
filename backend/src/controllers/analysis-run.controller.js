const prisma = require('../lib/prisma');

const NEAR_EXPIRY_DAYS = 7;
const AI_TIMEOUT_MS = 8000;

const isPositiveIntString = (value) =>
    typeof value === 'string' && /^[1-9]\d*$/.test(value) &&
    Number.isSafeInteger(Number(value));

const toDecimalString = (value) => value === null || value === undefined
    ? null
    : value.toFixed ? value.toFixed(3) : String(value);

const toDateString = (date) => date.toISOString().slice(0, 10);

const operationalDate = () => {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Jakarta',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).formatToParts(new Date());
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return `${values.year}-${values.month}-${values.day}`;
};

const diffDays = (from, to) => Math.floor(
    (new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) /
    86400000
);

const buildForecast = async () => {
    const today = operationalDate();
    const [items, batches, flocks, feedRules] = await Promise.all([
        prisma.item.findMany({
            where: { isActive: true },
            select: {
                id: true,
                category: true,
                unit: true,
                minStockAlert: true,
                leadTimeDays: true,
                expiryRequired: true
            }
        }),
        prisma.batch.findMany({
            where: {
                remainingQty: { gt: 0 },
                item: { isActive: true }
            },
            orderBy: [{ expiryDate: 'asc' }, { arrivalDate: 'asc' }, { id: 'asc' }],
            select: {
                id: true,
                itemId: true,
                batchCode: true,
                remainingQty: true,
                arrivalDate: true,
                expiryDate: true,
                state: true
            }
        }),
        prisma.flock.findMany({
            where: { isActive: true },
            select: { id: true, population: true, hatchDate: true }
        }),
        prisma.feedRule.findMany({
            include: {
                item: {
                    select: { id: true, isActive: true, category: true, unit: true }
                }
            }
        })
    ]);

    const itemForecasts = items.map(item => {
        const usableBatches = batches
            .filter(batch => batch.itemId === item.id)
            .filter(batch => batch.state === 'available')
            .filter(batch => toDateString(batch.arrivalDate) <= today)
            .filter(batch => batch.expiryDate
                ? diffDays(today, toDateString(batch.expiryDate)) >= 0
                : !item.expiryRequired)
            .sort((a, b) =>
                (a.expiryDate?.getTime() ?? Infinity) -
                (b.expiryDate?.getTime() ?? Infinity));

        const usableQty = usableBatches.reduce(
            (sum, batch) => sum + Number(batch.remainingQty),
            0
        );
        const horizonDays = item.leadTimeDays ?? 0;
        let dailyDemand = 0;

        for (const flock of flocks) {
            const ageDays = Math.max(0, diffDays(toDateString(flock.hatchDate), today));
            const rule = feedRules.find(candidate =>
                candidate.itemId === item.id &&
                candidate.item.isActive &&
                candidate.item.category === 'feed' &&
                candidate.item.unit === 'kg' &&
                candidate.flockId === flock.id &&
                ageDays >= candidate.ageFromDays &&
                ageDays <= candidate.ageToDays);

            if (rule) {
                dailyDemand += Number(flock.population) * Number(rule.kgPerBirdDay);
            }
        }

        const forecastDemand = dailyDemand * horizonDays;
        const suggestedQty = Math.max(0, forecastDemand - usableQty);
        const risks = [];
        const nearExpiry = usableBatches
            .filter(batch => batch.expiryDate &&
                diffDays(today, toDateString(batch.expiryDate)) <= NEAR_EXPIRY_DAYS)
            .map(batch => ({
                batchId: batch.id,
                batchCode: batch.batchCode,
                expiryDate: toDateString(batch.expiryDate),
                daysRemaining: diffDays(today, toDateString(batch.expiryDate))
            }));

        if (usableQty <= Number(item.minStockAlert)) risks.push('LOW_STOCK');
        if (nearExpiry.length > 0) risks.push('NEAR_EXPIRY');

        return {
            itemId: item.id,
            category: item.category,
            unit: item.unit,
            horizonDays,
            dailyDemand: Number(dailyDemand.toFixed(5)),
            forecastDemand: Number(forecastDemand.toFixed(3)),
            usableQty: Number(usableQty.toFixed(3)),
            minStockAlert: Number(item.minStockAlert),
            suggestedQty: Number(suggestedQty.toFixed(3)),
            fefoBatchIds: usableBatches.map(batch => batch.id),
            nearExpiry,
            risks
        };
    });

    return {
        operationalDate: today,
        riskDefinitions: {
            LOW_STOCK: 'Usable stock is at or below minimum stock alert.',
            NEAR_EXPIRY: 'Usable batch expires within 7 days.'
        },
        items: itemForecasts
    };
};

const fallbackAdvisory = (forecast) => ({
    status: 'fallback',
    reason: 'AI advisory unavailable; deterministic forecast is authoritative.',
    narrative: 'Deterministic forecast completed. Review the risk flags and suggested quantities before creating purchase plans.',
    riskSummary: forecast.items
        .filter(item => item.risks.length > 0)
        .map(item => ({ itemId: item.id, risks: item.risks }))
});

const requestAIAdvisory = async (forecast) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        return fallbackAdvisory(forecast);
    }

    const model = process.env.GEMINI_MODEL || 'gemini-2.0-flash';
    const promptFacts = {
        operationalDate: forecast.operationalDate,
        items: forecast.items.map(item => ({
            itemId: item.itemId,
            category: item.category,
            unit: item.unit,
            horizonDays: item.horizonDays,
            dailyDemand: item.dailyDemand,
            forecastDemand: item.forecastDemand,
            usableQty: item.usableQty,
            minStockAlert: item.minStockAlert,
            suggestedQty: item.suggestedQty,
            risks: item.risks
        }))
    };

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);

    try {
        const response = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-goog-api-key': apiKey
                },
                body: JSON.stringify({
                    contents: [{
                        role: 'user',
                        parts: [{
                            text: `Return JSON only with keys narrative and riskSummary. Do not include credentials, names, emails, or supplier data. Advisory facts: ${JSON.stringify(promptFacts)}`
                        }]
                    }],
                    generationConfig: {
                        responseMimeType: 'application/json',
                        temperature: 0
                    }
                }),
                signal: controller.signal
            }
        );

        if (!response.ok) {
            return fallbackAdvisory(forecast);
        }

        const payload = await response.json();
        const text = payload.candidates?.[0]?.content?.parts
            ?.map(part => part.text || '')
            .join('') || '';
        const parsed = JSON.parse(text);

        if (typeof parsed.narrative !== 'string' || !Array.isArray(parsed.riskSummary)) {
            return fallbackAdvisory(forecast);
        }

        return {
            status: 'success',
            reason: 'AI advisory generated.',
            narrative: parsed.narrative,
            riskSummary: parsed.riskSummary
        };
    } catch {
        return fallbackAdvisory(forecast);
    } finally {
        clearTimeout(timeout);
    }
};

const createAnalysisRun = async (req, res, next) => {
    let runId;

    try {
        const run = await prisma.analysisRun.create({
            data: {
                triggeredByUserId: req.authUser.id,
                status: 'running',
                inputSnapshot: {},
                aiSummaryLog: {}
            }
        });
        runId = run.id;

        const forecast = await buildForecast();
        const advisory = await requestAIAdvisory(forecast);
        const completed = await prisma.analysisRun.update({
            where: { id: run.id },
            data: {
                status: 'success',
                finishedAt: new Date(),
                inputSnapshot: forecast,
                aiSummaryLog: {
                    advisory,
                    deterministic: {
                        riskCount: forecast.items.reduce(
                            (count, item) => count + item.risks.length,
                            0
                        )
                    }
                }
            }
        });

        return res.status(201).json({ data: completed });
    } catch (error) {
        if (runId) {
            try {
                await prisma.analysisRun.update({
                    where: { id: runId },
                    data: {
                        status: 'failed',
                        finishedAt: new Date()
                    }
                });
            } catch (statusError) {
                console.error('Failed to mark analysis run as failed:', statusError);
            }
        }

        next(error);
    }
};

const getAnalysisRuns = async (req, res, next) => {
    try {
        const page = req.query.page === undefined ? 1 : Number(req.query.page);
        const limit = req.query.limit === undefined ? 20 : Number(req.query.limit);

        if (!Number.isSafeInteger(page) || page < 1 ||
            !Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
            return res.status(400).json({
                error: { code: 'INVALID_INPUT', message: 'Invalid page or limit.' }
            });
        }

        const [runs, total] = await Promise.all([
            prisma.analysisRun.findMany({
                orderBy: { startedAt: 'desc' },
                skip: (page - 1) * limit,
                take: limit
            }),
            prisma.analysisRun.count()
        ]);

        return res.status(200).json({
            data: runs,
            meta: { page, limit, total }
        });
    } catch (error) {
        next(error);
    }
};

const getAnalysisRunById = async (req, res, next) => {
    try {
        const { id } = req.params;
        if (!isPositiveIntString(id)) {
            return res.status(400).json({
                error: { code: 'INVALID_INPUT', message: 'Analysis run id must be a positive integer.' }
            });
        }

        const run = await prisma.analysisRun.findUnique({
            where: { id: Number(id) },
            include: { purchasePlans: true }
        });

        if (!run) {
            return res.status(404).json({
                error: { code: 'NOT_FOUND', message: 'Analysis run not found.' }
            });
        }

        return res.status(200).json({ data: run });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    createAnalysisRun,
    getAnalysisRuns,
    getAnalysisRunById
};
