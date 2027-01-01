const prisma = require('../lib/prisma');

const isPositiveInt = (value) => Number.isSafeInteger(value) && value > 0;
const isPositiveIntString = (value) =>
    typeof value === 'string' && /^[1-9]\d*$/.test(value) &&
    Number.isSafeInteger(Number(value));

const decimalPattern = /^\d{1,5}(\.\d{1,5})?$/;

const formatRule = (rule) => ({
    id: rule.id,
    flockId: rule.flockId,
    itemId: rule.itemId,
    ageFromDays: rule.ageFromDays,
    ageToDays: rule.ageToDays,
    kgPerBirdDay: rule.kgPerBirdDay.toFixed(5),
    sourceNote: rule.sourceNote,
    item: rule.item
        ? {
            id: rule.item.id,
            name: rule.item.name,
            category: rule.item.category,
            unit: rule.item.unit,
            isActive: rule.item.isActive
        }
        : undefined
});

const validateRuleInput = (body, requireItemId = true) => {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return 'Request body must be a JSON object.';
    }

    const allowedFields = [
        'itemId',
        'ageFromDays',
        'ageToDays',
        'kgPerBirdDay',
        'sourceNote'
    ];
    const unknownFields = Object.keys(body).filter(field => !allowedFields.includes(field));

    if (unknownFields.length > 0) {
        return `Unknown fields: ${unknownFields.join(', ')}.`;
    }

    if (requireItemId && !isPositiveInt(body.itemId)) {
        return 'itemId must be a positive integer.';
    }

    if (body.itemId !== undefined && !isPositiveInt(body.itemId)) {
        return 'itemId must be a positive integer.';
    }

    if (body.ageFromDays !== undefined &&
        (!Number.isSafeInteger(body.ageFromDays) || body.ageFromDays < 0)) {
        return 'ageFromDays must be a nonnegative integer.';
    }

    if (body.ageToDays !== undefined &&
        (!Number.isSafeInteger(body.ageToDays) || body.ageToDays < 0)) {
        return 'ageToDays must be a nonnegative integer.';
    }

    if (body.ageFromDays !== undefined && body.ageToDays !== undefined &&
        body.ageToDays < body.ageFromDays) {
        return 'ageToDays must be greater than or equal to ageFromDays.';
    }

    if (body.kgPerBirdDay !== undefined &&
        (typeof body.kgPerBirdDay !== 'string' ||
            !decimalPattern.test(body.kgPerBirdDay) ||
            Number(body.kgPerBirdDay) <= 0)) {
        return 'kgPerBirdDay must be a positive decimal with up to 5 decimal places.';
    }

    if (body.sourceNote !== undefined &&
        (typeof body.sourceNote !== 'string' ||
            body.sourceNote.trim().length === 0)) {
        return 'sourceNote must be a non-empty string.';
    }

    return null;
};

const getFeedRulesByFlock = async (req, res, next) => {
    try {
        const { id } = req.params;

        if (!isPositiveIntString(id)) {
            return res.status(400).json({
                error: { code: 'INVALID_INPUT', message: 'Flock id must be a positive integer.' }
            });
        }

        const flock = await prisma.flock.findUnique({
            where: { id: Number(id) },
            select: { id: true }
        });

        if (!flock) {
            return res.status(404).json({
                error: { code: 'NOT_FOUND', message: 'Flock not found.' }
            });
        }

        const rules = await prisma.feedRule.findMany({
            where: { flockId: flock.id },
            orderBy: [{ ageFromDays: 'asc' }, { id: 'asc' }],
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
        });

        return res.status(200).json({ data: rules.map(formatRule) });
    } catch (error) {
        next(error);
    }
};

const createFeedRule = async (req, res, next) => {
    try {
        const { id } = req.params;

        if (!isPositiveIntString(id)) {
            return res.status(400).json({
                error: { code: 'INVALID_INPUT', message: 'Flock id must be a positive integer.' }
            });
        }

        const validationError = validateRuleInput(req.body, true);
        if (validationError) {
            return res.status(400).json({
                error: { code: 'INVALID_INPUT', message: validationError }
            });
        }

        if (req.body.ageFromDays === undefined ||
            req.body.ageToDays === undefined ||
            req.body.kgPerBirdDay === undefined ||
            req.body.sourceNote === undefined) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'itemId, ageFromDays, ageToDays, kgPerBirdDay, and sourceNote are required.'
                }
            });
        }

        const flock = await prisma.flock.findUnique({
            where: { id: Number(id) },
            select: { id: true }
        });

        if (!flock) {
            return res.status(404).json({
                error: { code: 'NOT_FOUND', message: 'Flock not found.' }
            });
        }

        const item = await prisma.item.findUnique({
            where: { id: req.body.itemId },
            select: { id: true, category: true, unit: true, isActive: true }
        });

        if (!item) {
            return res.status(404).json({
                error: { code: 'NOT_FOUND', message: 'Item not found.' }
            });
        }

        if (!item.isActive || item.category !== 'feed' || item.unit.trim().toLowerCase() !== 'kg') {
            return res.status(422).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Feed rule item must be an active feed item using kg.'
                }
            });
        }

        const rule = await prisma.feedRule.create({
            data: {
                flockId: flock.id,
                itemId: item.id,
                ageFromDays: req.body.ageFromDays,
                ageToDays: req.body.ageToDays,
                kgPerBirdDay: req.body.kgPerBirdDay,
                sourceNote: req.body.sourceNote.trim()
            },
            include: {
                item: {
                    select: { id: true, name: true, category: true, unit: true, isActive: true }
                }
            }
        });

        return res.status(201).json({ data: formatRule(rule) });
    } catch (error) {
        if (error.code === 'P2003') {
            return res.status(404).json({
                error: { code: 'NOT_FOUND', message: 'Flock or item not found.' }
            });
        }

        if (error.code === 'P0001' || error.message?.includes('Overlapping feed rule')) {
            return res.status(409).json({
                error: { code: 'OVERLAPPING_FEED_RULE', message: 'Feed rule age range overlaps an existing rule.' }
            });
        }

        next(error);
    }
};

const updateFeedRule = async (req, res, next) => {
    try {
        const { id } = req.params;

        if (!isPositiveIntString(id)) {
            return res.status(400).json({
                error: { code: 'INVALID_INPUT', message: 'Feed rule id must be a positive integer.' }
            });
        }

        const validationError = validateRuleInput(req.body, false);
        if (validationError) {
            return res.status(400).json({
                error: { code: 'INVALID_INPUT', message: validationError }
            });
        }

        const existing = await prisma.feedRule.findUnique({
            where: { id: Number(id) },
            select: { id: true, ageFromDays: true, ageToDays: true }
        });

        if (!existing) {
            return res.status(404).json({
                error: { code: 'NOT_FOUND', message: 'Feed rule not found.' }
            });
        }

        const ageFromDays = req.body.ageFromDays ?? existing.ageFromDays;
        const ageToDays = req.body.ageToDays ?? existing.ageToDays;

        if (ageToDays < ageFromDays) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'ageToDays must be greater than or equal to ageFromDays.'
                }
            });
        }

        const data = {};
        if (req.body.itemId !== undefined) data.itemId = req.body.itemId;
        if (req.body.ageFromDays !== undefined) data.ageFromDays = req.body.ageFromDays;
        if (req.body.ageToDays !== undefined) data.ageToDays = req.body.ageToDays;
        if (req.body.kgPerBirdDay !== undefined) data.kgPerBirdDay = req.body.kgPerBirdDay;
        if (req.body.sourceNote !== undefined) data.sourceNote = req.body.sourceNote.trim();

        if (data.itemId !== undefined) {
            const item = await prisma.item.findUnique({
                where: { id: data.itemId },
                select: { id: true, category: true, unit: true, isActive: true }
            });

            if (!item) {
                return res.status(404).json({
                    error: { code: 'NOT_FOUND', message: 'Item not found.' }
                });
            }

            if (!item.isActive || item.category !== 'feed' || item.unit.trim().toLowerCase() !== 'kg') {
                return res.status(422).json({
                    error: {
                        code: 'INVALID_INPUT',
                        message: 'Feed rule item must be an active feed item using kg.'
                    }
                });
            }
        }

        const rule = await prisma.feedRule.update({
            where: { id: Number(id) },
            data,
            include: {
                item: {
                    select: { id: true, name: true, category: true, unit: true, isActive: true }
                }
            }
        });

        return res.status(200).json({ data: formatRule(rule) });
    } catch (error) {
        if (error.code === 'P2003') {
            return res.status(404).json({
                error: { code: 'NOT_FOUND', message: 'Item not found.' }
            });
        }

        if (error.code === 'P0001' || error.message?.includes('Overlapping feed rule')) {
            return res.status(409).json({
                error: { code: 'OVERLAPPING_FEED_RULE', message: 'Feed rule age range overlaps an existing rule.' }
            });
        }

        next(error);
    }
};

const deleteFeedRule = async (req, res, next) => {
    try {
        const { id } = req.params;

        if (!isPositiveIntString(id)) {
            return res.status(400).json({
                error: { code: 'INVALID_INPUT', message: 'Feed rule id must be a positive integer.' }
            });
        }

        const existing = await prisma.feedRule.findUnique({
            where: { id: Number(id) },
            select: { id: true }
        });

        if (!existing) {
            return res.status(404).json({
                error: { code: 'NOT_FOUND', message: 'Feed rule not found.' }
            });
        }

        await prisma.feedRule.delete({ where: { id: existing.id } });
        return res.status(204).send();
    } catch (error) {
        next(error);
    }
};

module.exports = {
    getFeedRulesByFlock,
    createFeedRule,
    updateFeedRule,
    deleteFeedRule
};
