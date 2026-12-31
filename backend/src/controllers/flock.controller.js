// Import Prisma database connection
const prisma = require('../lib/prisma');

const VALID_BREED_TYPES = ['broiler', 'layer'];

// Convert a Date into YYYY-MM-DD format
const toDateString = (date) => {
    return date.toISOString().slice(0, 10);
};

// Validate YYYY-MM-DD format and calendar validity
const isValidDate = (date) => {
    if (
        typeof date !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(date)
    ) {
        return false;
    }

    const parsedDate = new Date(`${date}T00:00:00.000Z`);

    return !Number.isNaN(parsedDate.getTime()) &&
        toDateString(parsedDate) === date;
};

// Get today's operational date in Asia/Jakarta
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

// Calculate age in days from hatchDate to operational date (UTC day math)
const calculateAgeDays = (hatchDateStr, todayStr) => {
    const hatchMs = new Date(`${hatchDateStr}T00:00:00.000Z`).getTime();
    const todayMs = new Date(`${todayStr}T00:00:00.000Z`).getTime();
    const msPerDay = 24 * 60 * 60 * 1000;

    return Math.max(0, Math.floor((todayMs - hatchMs) / msPerDay));
};

// Format a Flock DB record into the contract DTO
const formatFlockDto = (flock, todayStr) => {
    const hatchDateStr = toDateString(flock.hatchDate);

    return {
        id: flock.id,
        name: flock.name,
        breedType: flock.breedType,
        population: flock.population,
        hatchDate: hatchDateStr,
        isActive: flock.isActive,
        ageDays: calculateAgeDays(hatchDateStr, todayStr)
    };
};

// Check whether a value is a non-negative safe integer
const isNonNegativeInt = (val) => {
    return typeof val === 'number' && Number.isSafeInteger(val) && val >= 0;
};

// Check whether a string param is a positive safe integer
const isPositiveIntString = (val) => {
    return typeof val === 'string' && /^[1-9]\d*$/.test(val) && Number.isSafeInteger(Number(val));
};

// GET /flocks
const getFlocks = async (req, res, next) => {
    try {
        const {
            breedType,
            isActive,
            q,
            page = '1',
            limit = '20'
        } = req.query;

        if (
            typeof page !== 'string' ||
            typeof limit !== 'string' ||
            !/^[1-9]\d*$/.test(page) ||
            !/^[1-9]\d*$/.test(limit) ||
            !Number.isSafeInteger(Number(page)) ||
            !Number.isSafeInteger(Number(limit)) ||
            Number(limit) > 100
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Invalid page or limit. Limit must be between 1 and 100.'
                }
            });
        }

        if (
            breedType !== undefined &&
            (typeof breedType !== 'string' || !VALID_BREED_TYPES.includes(breedType))
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'breedType must be broiler or layer.'
                }
            });
        }

        if (
            isActive !== undefined &&
            isActive !== 'true' &&
            isActive !== 'false'
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'isActive must be true or false.'
                }
            });
        }

        if (q !== undefined && typeof q !== 'string') {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'q must be a string.'
                }
            });
        }

        const pageNumber = Number(page);
        const limitNumber = Number(limit);
        const skip = (pageNumber - 1) * limitNumber;

        if (!Number.isSafeInteger(skip)) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Pagination values are too large.'
                }
            });
        }

        const where = {};

        if (breedType !== undefined) {
            where.breedType = breedType;
        }

        if (isActive !== undefined) {
            where.isActive = isActive === 'true';
        }

        if (q !== undefined && q.trim().length > 0) {
            where.name = {
                contains: q.trim(),
                mode: 'insensitive'
            };
        }

        const [flocks, total] = await Promise.all([
            prisma.flock.findMany({
                where,
                orderBy: { id: 'asc' },
                skip,
                take: limitNumber
            }),
            prisma.flock.count({ where })
        ]);

        const today = getOperationalDate();

        return res.status(200).json({
            data: flocks.map((flock) => formatFlockDto(flock, today)),
            meta: {
                page: pageNumber,
                limit: limitNumber,
                total
            }
        });
    } catch (error) {
        next(error);
    }
};

// GET /flocks/:id
const getFlockById = async (req, res, next) => {
    try {
        const { id } = req.params;

        if (!isPositiveIntString(id)) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Flock id must be a positive integer.'
                }
            });
        }

        const flock = await prisma.flock.findUnique({
            where: { id: Number(id) }
        });

        if (!flock) {
            return res.status(404).json({
                error: {
                    code: 'NOT_FOUND',
                    message: 'Flock not found.'
                }
            });
        }

        const today = getOperationalDate();

        return res.status(200).json({
            data: formatFlockDto(flock, today)
        });
    } catch (error) {
        next(error);
    }
};

// POST /flocks
const createFlock = async (req, res, next) => {
    try {
        if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Invalid request body.'
                }
            });
        }

        const allowedFields = ['name', 'breedType', 'population', 'hatchDate', 'isActive'];
        const unknownFields = Object.keys(req.body).filter(
            (field) => !allowedFields.includes(field)
        );

        if (unknownFields.length > 0) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Unknown field in request body.'
                }
            });
        }

        const { name, breedType, population, hatchDate, isActive } = req.body;

        if (typeof name !== 'string' || name.trim().length === 0 || name.trim().length > 150) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'name must be a non-empty string with at most 150 characters.'
                }
            });
        }

        if (typeof breedType !== 'string' || !VALID_BREED_TYPES.includes(breedType)) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'breedType must be broiler or layer.'
                }
            });
        }

        if (!isNonNegativeInt(population)) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'population must be an integer greater than or equal to 0.'
                }
            });
        }

        if (!isValidDate(hatchDate)) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'hatchDate must be a valid date in YYYY-MM-DD format.'
                }
            });
        }

        if (isActive !== undefined && typeof isActive !== 'boolean') {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'isActive must be a boolean.'
                }
            });
        }

        const today = getOperationalDate();

        if (hatchDate > today) {
            return res.status(422).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'hatchDate cannot be in the future.'
                }
            });
        }

        const created = await prisma.flock.create({
            data: {
                name: name.trim(),
                breedType,
                population,
                hatchDate: new Date(`${hatchDate}T00:00:00.000Z`),
                isActive: isActive !== undefined ? isActive : true
            }
        });

        return res.status(201).json({
            data: formatFlockDto(created, today)
        });
    } catch (error) {
        next(error);
    }
};

// PATCH /flocks/:id
const updateFlock = async (req, res, next) => {
    try {
        const { id } = req.params;

        if (!isPositiveIntString(id)) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Flock id must be a positive integer.'
                }
            });
        }

        if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Invalid request body.'
                }
            });
        }

        const allowedFields = ['name', 'breedType', 'population', 'hatchDate', 'isActive'];
        const unknownFields = Object.keys(req.body).filter(
            (field) => !allowedFields.includes(field)
        );

        if (unknownFields.length > 0) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Unknown field in request body.'
                }
            });
        }

        const { name, breedType, population, hatchDate, isActive } = req.body;
        const updateData = {};
        const today = getOperationalDate();

        if (name !== undefined) {
            if (typeof name !== 'string' || name.trim().length === 0 || name.trim().length > 150) {
                return res.status(400).json({
                    error: {
                        code: 'INVALID_INPUT',
                        message: 'name must be a non-empty string with at most 150 characters.'
                    }
                });
            }
            updateData.name = name.trim();
        }

        if (breedType !== undefined) {
            if (typeof breedType !== 'string' || !VALID_BREED_TYPES.includes(breedType)) {
                return res.status(400).json({
                    error: {
                        code: 'INVALID_INPUT',
                        message: 'breedType must be broiler or layer.'
                    }
                });
            }
            updateData.breedType = breedType;
        }

        if (population !== undefined) {
            if (!isNonNegativeInt(population)) {
                return res.status(400).json({
                    error: {
                        code: 'INVALID_INPUT',
                        message: 'population must be an integer greater than or equal to 0.'
                    }
                });
            }
            updateData.population = population;
        }

        if (hatchDate !== undefined) {
            if (!isValidDate(hatchDate)) {
                return res.status(400).json({
                    error: {
                        code: 'INVALID_INPUT',
                        message: 'hatchDate must be a valid date in YYYY-MM-DD format.'
                    }
                });
            }
            if (hatchDate > today) {
                return res.status(422).json({
                    error: {
                        code: 'INVALID_INPUT',
                        message: 'hatchDate cannot be in the future.'
                    }
                });
            }
            updateData.hatchDate = new Date(`${hatchDate}T00:00:00.000Z`);
        }

        if (isActive !== undefined) {
            if (typeof isActive !== 'boolean') {
                return res.status(400).json({
                    error: {
                        code: 'INVALID_INPUT',
                        message: 'isActive must be a boolean.'
                    }
                });
            }
            updateData.isActive = isActive;
        }

        if (Object.keys(updateData).length === 0) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'At least one updatable field must be provided.'
                }
            });
        }

        const flockId = Number(id);
        const existing = await prisma.flock.findUnique({
            where: { id: flockId }
        });

        if (!existing) {
            return res.status(404).json({
                error: {
                    code: 'NOT_FOUND',
                    message: 'Flock not found.'
                }
            });
        }

        const updated = await prisma.flock.update({
            where: { id: flockId },
            data: updateData
        });

        return res.status(200).json({
            data: formatFlockDto(updated, today)
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    getFlocks,
    getFlockById,
    createFlock,
    updateFlock
};
