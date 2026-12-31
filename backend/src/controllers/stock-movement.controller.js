
// Import Prisma database connection
const prisma = require('../lib/prisma');

// Handle GET /stock-movements
const getStockMovements = async (req, res, next) => {
    try {
        // Get query parameters from the request URL
        const {
            itemId,
            flockId,
            type,
            from,
            to,
            page = '1',
            limit = '20'
        } = req.query;

        // Available stock movement types
        const validTypes = [
            'in',
            'out',
            'adjust_in',
            'adjust_out',
            'disposal'
        ];

        // Validate pagination parameters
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

        // Validate item ID filter
        if (
            itemId !== undefined &&
            (
                typeof itemId !== 'string' ||
                !/^[1-9]\d*$/.test(itemId) ||
                !Number.isSafeInteger(Number(itemId))
            )
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'itemId must be a positive integer.'
                }
            });
        }

        // Validate flock ID filter
        if (
            flockId !== undefined &&
            (
                typeof flockId !== 'string' ||
                !/^[1-9]\d*$/.test(flockId) ||
                !Number.isSafeInteger(Number(flockId))
            )
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'flockId must be a positive integer.'
                }
            });
        }

        // Validate movement type filter
        if (
            type !== undefined &&
            (
                typeof type !== 'string' ||
                !validTypes.includes(type)
            )
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Invalid stock movement type.'
                }
            });
        }

        // Validate a date filter's format and calendar validity
        const isValidDate = (date) => {
            if (
                typeof date !== 'string' ||
                !/^\d{4}-\d{2}-\d{2}$/.test(date)
            ) {
                return false;
            }

            const parsedDate = new Date(`${date}T00:00:00.000Z`);

            return !Number.isNaN(parsedDate.getTime()) &&
                parsedDate.toISOString().slice(0, 10) === date;
        };

        // Validate the starting date
        if (from !== undefined && !isValidDate(from)) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'from must be a valid date in YYYY-MM-DD format.'
                }
            });
        }

        // Validate the ending date
        if (to !== undefined && !isValidDate(to)) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'to must be a valid date in YYYY-MM-DD format.'
                }
            });
        }

        // Make sure the starting date is not later than the ending date
        if (from !== undefined && to !== undefined && from > to) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'from cannot be later than to.'
                }
            });
        }

        // Convert pagination parameters into numbers
        const pageNumber = Number(page);
        const limitNumber = Number(limit);

        // Calculate the number of records to skip
        const skip = (pageNumber - 1) * limitNumber;

        // Validate the calculated pagination position
        if (!Number.isSafeInteger(skip)) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Pagination values are too large.'
                }
            });
        }

        // Prepare database filters
        const where = {};

        // Apply item ID filter through the related batch
        if (itemId !== undefined) {
            where.batch = {
                is: {
                    itemId: Number(itemId)
                }
            };
        }

        // Apply flock ID filter
        if (flockId !== undefined) {
            where.flockId = Number(flockId);
        }

        // Apply movement type filter
        if (type !== undefined) {
            where.type = type;
        }

        // Convert a WIB calendar date into its UTC boundary
        const getWibBoundary = (date) => {
            return new Date(
                new Date(`${date}T00:00:00.000Z`).getTime() -
                (7 * 60 * 60 * 1000)
            );
        };

        // Apply inclusive WIB date filters using a half-open range
        if (from !== undefined || to !== undefined) {
            where.movementDate = {};

            if (from !== undefined) {
                // Starting at midnight WIB on the selected date
                where.movementDate.gte = getWibBoundary(from);
            }

            if (to !== undefined) {
                // Ending just before midnight WIB on the following date
                const nextDate = new Date(
                    `${to}T00:00:00.000Z`
                );

                nextDate.setUTCDate(nextDate.getUTCDate() + 1);

                const nextDateKey = nextDate.toISOString().slice(0, 10);

                where.movementDate.lt = getWibBoundary(nextDateKey);
            }
        }

        // Get matching stock movements and their total count
        const [movements, total] = await Promise.all([
            prisma.stockMovement.findMany({
                where,
                orderBy: [
                    {
                        movementDate: 'desc'
                    },
                    {
                        id: 'desc'
                    }
                ],
                skip,
                take: limitNumber,
                select: {
                    id: true,
                    batchId: true,
                    flockId: true,
                    userId: true,
                    type: true,
                    quantity: true,
                    notes: true,
                    requestKey: true,
                    movementDate: true,
                    batch: {
                        select: {
                            itemId: true
                        }
                    }
                }
            }),

            prisma.stockMovement.count({
                where
            })
        ]);

        // Convert database records into the API response format
        const formattedMovements = movements.map(movement => {
            // Remove the internal batch relation from the response
            const {
                batch,
                quantity,
                ...movementData
            } = movement;

            return {
                ...movementData,
                itemId: batch.itemId,
                quantity: quantity.toFixed(3)
            };
        });

        // Return stock movements and pagination metadata
        return res.status(200).json({
            data: formattedMovements,
            meta: {
                page: pageNumber,
                limit: limitNumber,
                total
            }
        });

    } catch (error) {
        // Pass unexpected errors to Express error handling
        next(error);
    }
};

// Export stock movement controller
module.exports = {
    getStockMovements
};
