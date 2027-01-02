const prisma = require('../lib/prisma');
const { buildItemForecast } = require('../lib/forecast');
const { executeTool, toolDefinitions } = require('../lib/ai-tools');

const AI_TIMEOUT_MS = 30000;

const isPositiveIntString = (value) =>
    typeof value === 'string' && /^[1-9]\d*$/.test(value) &&
    Number.isSafeInteger(Number(value));

const contractError = (statusCode, code, message, details) =>
    Object.assign(new Error(message), { statusCode, code, details });

const validateAdvisoryEvidence = (parsed, forecast) => {
    if (parsed.outcome !== forecast.outcome ||
        typeof parsed.narrative !== 'string' ||
        parsed.narrative.trim().length === 0 ||
        !Array.isArray(parsed.warnings) ||
        parsed.warnings.some(warning => typeof warning !== 'string')) {
        return false;
    }

    return true;
};

const getAiAdvisory = async (forecast) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        throw contractError(503, 'AI_UNAVAILABLE', 'AI advisory is unavailable.', {
            reason: 'GEMINI_API_KEY is not configured'
        });
    }

    const model = process.env.GEMINI_MODEL || 'gemini-2.0-flash';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);

    try {
        const response = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    contents: [{
                        role: 'user',
                        parts: [{
                            text: `Return JSON only with keys outcome,narrative,warnings. Use only deterministic facts below. Do not invent numbers or include credentials, names, emails, suppliers, or chain-of-thought. Facts: ${JSON.stringify({
                                itemId: forecast.snapshot.itemId,
                                asOfDate: forecast.snapshot.asOfDate,
                                coverageDays: forecast.snapshot.coverageDays,
                                unit: forecast.snapshot.item.unit,
                                usableQty: forecast.snapshot.usableQty,
                                demandBeforeArrival: forecast.snapshot.demandBeforeArrival,
                                demandAfterArrival: forecast.snapshot.demandAfterArrival,
                                shortfallBeforeArrival: forecast.snapshot.shortfallBeforeArrival,
                                shortfallAfterArrival: forecast.snapshot.shortfallAfterArrival,
                                suggestedQty: forecast.snapshot.suggestedQty,
                                risks: forecast.snapshot.risks,
                                missingData: forecast.snapshot.missingData,
                                outcome: forecast.outcome
                            })}`
                        }]
                    }],
                    tools: [{
                        functionDeclarations: Object.entries(toolDefinitions).map(([name, definition]) => ({
                            name,
                            description: definition.description,
                            parameters: definition.parameters
                        }))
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
            throw contractError(503, 'AI_UNAVAILABLE', 'AI advisory is unavailable.', {
                status: response.status
            });
        }

        const payload = await response.json();
        const parts = payload.candidates?.[0]?.content?.parts || [];
        const toolCalls = parts
            .filter(part => part.functionCall)
            .slice(0, 5);
        const toolEvidence = [];

        for (const part of toolCalls) {
            const name = part.functionCall.name;
            const args = part.functionCall.args || {};
            const startedAt = new Date();
            const result = await executeTool(
                name,
                args,
                forecast.snapshot.itemId,
                forecast
            );
            toolEvidence.push({
                name,
                itemId: args.itemId,
                status: 'success',
                startedAt,
                finishedAt: new Date(),
                result
            });
        }

        const text = parts
            .filter(part => typeof part.text === 'string')
            .map(part => part.text)
            .join('');
        const parsed = text ? JSON.parse(text) : {
            outcome: forecast.outcome,
            narrative: 'Deterministic forecast completed.',
            warnings: forecast.snapshot.missingData
        };

        if (!validateAdvisoryEvidence(parsed, forecast)) {
            throw contractError(503, 'AI_INVALID_OUTPUT', 'AI advisory returned invalid output.', {});
        }

        return {
            ...parsed,
            toolEvidence
        };
    } catch (error) {
        if (error.statusCode) throw error;
        if (error.name === 'AbortError') {
            throw contractError(503, 'AI_TIMEOUT', 'AI advisory timed out.', {});
        }
        throw contractError(503, 'AI_INVALID_OUTPUT', 'AI advisory returned invalid output.', {});
    } finally {
        clearTimeout(timeout);
    }
};

const createAnalysisRun = async (req, res, next) => {
    let run;

    try {
        const body = req.body || {};
        const itemId = body.itemId;
        const coverageDays = body.coverageDays === undefined ? 3 : body.coverageDays;

        if (!Number.isSafeInteger(itemId) || itemId <= 0 ||
            !Number.isSafeInteger(coverageDays) ||
            coverageDays < 1 || coverageDays > 14) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'itemId must be positive and coverageDays must be between 1 and 14.'
                }
            });
        }

        const unknownFields = Object.keys(body).filter(
            field => !['itemId', 'coverageDays'].includes(field)
        );
        if (unknownFields.length > 0) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: `Unknown fields: ${unknownFields.join(', ')}.`
                }
            });
        }

        const activeRun = await prisma.analysisRun.findFirst({
            where: {
                status: 'running',
                inputSnapshot: {
                    path: ['itemId'],
                    equals: itemId
                }
            },
            orderBy: { startedAt: 'desc' }
        });
        if (activeRun) {
            return res.status(409).json({
                error: {
                    code: 'ANALYSIS_RUNNING',
                    message: 'An analysis is already running for this item.',
                    details: { runId: activeRun.id }
                }
            });
        }

        run = await prisma.analysisRun.create({
            data: {
                triggeredByUserId: req.authUser.id,
                status: 'running',
                inputSnapshot: { itemId, coverageDays },
                aiSummaryLog: {}
            }
        });

        const forecast = await buildItemForecast(itemId, coverageDays);
        if (!forecast) {
            throw contractError(404, 'NOT_FOUND', 'Item not found.', { runId: run.id });
        }

        const advisory = await getAiAdvisory(forecast);
        const estimatedCost = forecast.snapshot.suggestedQty *
            Number(forecast.snapshot.item.pricePerUnit || 0);
        const completed = await prisma.analysisRun.update({
            where: { id: run.id },
            data: {
                status: 'success',
                finishedAt: new Date(),
                inputSnapshot: forecast.snapshot,
                aiSummaryLog: {
                    version: 1,
                    outcome: forecast.outcome,
                    fingerprint: forecast.fingerprint,
                    deterministic: forecast.snapshot,
                    dailyDemandQty: forecast.snapshot.demandByDay
                        .reduce((sum, day) => sum + day.demandQty, 0) /
                        Math.max(1, forecast.snapshot.demandByDay.length),
                    shortfallBeforeArrivalQty: forecast.snapshot.shortfallBeforeArrival,
                    shortfallAfterArrivalQty: forecast.snapshot.shortfallAfterArrival,
                    suggestedQty: forecast.snapshot.suggestedQty,
                    estimatedCost: Number(estimatedCost.toFixed(2)),
                    firstShortfallDate: forecast.snapshot.firstShortfallDate,
                    advisory,
                    warnings: advisory.warnings,
                    toolCalls: advisory.toolEvidence || []
                }
            }
        });

        return res.status(201).json({ data: completed });
    } catch (error) {
        if (run) {
            await prisma.analysisRun.update({
                where: { id: run.id },
                data: {
                    status: 'failed',
                    finishedAt: new Date(),
                    aiSummaryLog: {
                        errorCode: error.code || 'INTERNAL_ERROR',
                        message: error.message
                    }
                }
            }).catch(() => {});

            error.details = {
                ...(error.details || {}),
                runId: run.id
            };
        }
        next(error);
    }
};

const getAnalysisRuns = async (req, res, next) => {
    try {
        await prisma.analysisRun.updateMany({
            where: {
                status: 'running',
                startedAt: {
                    lt: new Date(Date.now() - AI_TIMEOUT_MS)
                }
            },
            data: {
                status: 'failed',
                finishedAt: new Date(),
                aiSummaryLog: {
                    errorCode: 'AI_TIMEOUT',
                    message: 'Analysis run exceeded the allowed timeout.'
                }
            }
        });

        const page = req.query.page === undefined ? 1 : Number(req.query.page);
        const limit = req.query.limit === undefined ? 20 : Number(req.query.limit);
        const status = req.query.status;
        const itemId = req.query.itemId;

        if (!Number.isSafeInteger(page) || page < 1 ||
            !Number.isSafeInteger(limit) || limit < 1 || limit > 100 ||
            (status !== undefined && !['running', 'success', 'failed'].includes(status)) ||
            (itemId !== undefined && (!isPositiveIntString(itemId)))) {
            return res.status(400).json({
                error: { code: 'INVALID_INPUT', message: 'Invalid analysis filter or pagination.' }
            });
        }

        const where = {};
        if (status) where.status = status;
        if (itemId) {
            where.inputSnapshot = {
                path: ['itemId'],
                equals: Number(itemId)
            };
        }

        const [runs, total] = await Promise.all([
            prisma.analysisRun.findMany({
                where,
                orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
                skip: (page - 1) * limit,
                take: limit
            }),
            prisma.analysisRun.count({ where })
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
        await prisma.analysisRun.updateMany({
            where: {
                status: 'running',
                startedAt: {
                    lt: new Date(Date.now() - AI_TIMEOUT_MS)
                }
            },
            data: {
                status: 'failed',
                finishedAt: new Date(),
                aiSummaryLog: {
                    errorCode: 'AI_TIMEOUT',
                    message: 'Analysis run exceeded the allowed timeout.'
                }
            }
        });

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
