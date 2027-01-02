
// Import Prisma database connection
const prisma = require('../lib/prisma');


// Convert a date into YYYY-MM-DD format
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

// Convert a decimal quantity into thousandths using BigInt
const decimalToMilliUnits = (value) => {
    const normalized = typeof value.toFixed === 'function'
        ? value.toFixed(3)
        : String(value);

    const [whole, fraction = ''] = normalized.split('.');

    return BigInt(whole) * 1000n +
        BigInt(fraction.padEnd(3, '0').slice(0, 3));
};

// Convert thousandths back into a decimal string
const milliUnitsToDecimal = (value) => {
    const whole = value / 1000n;
    const fraction = (value % 1000n).toString().padStart(3, '0');

    return `${whole}.${fraction}`;
};

// Calculate physical and usable quantities for an item
const calculateItemStock = (batches, item, today) => {
    let physicalQty = 0n;
    let usableQty = 0n;

    for (const batch of batches) {
        const remaining = decimalToMilliUnits(batch.remainingQty);

        // Add every batch balance to physical stock
        physicalQty += remaining;

        const arrivalDate = toDateString(batch.arrivalDate);

        const expiryDate = batch.expiryDate
            ? toDateString(batch.expiryDate)
            : null;

        // Check whether the batch is currently usable
        const isUsable =
            batch.state === 'available' &&
            remaining > 0n &&
            arrivalDate <= today &&
            (
                expiryDate
                    ? expiryDate >= today
                    : !item.expiryRequired
            );

        if (isUsable) {
            usableQty += remaining;
        }
    }

    return {
        physicalQty: milliUnitsToDecimal(physicalQty),
        usableQty: milliUnitsToDecimal(usableQty)
    };
};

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
        const isValidFilterDate = (date) => {
            return isValidDate(date);
        };

        // Validate the starting date
        if (from !== undefined && !isValidFilterDate(from)) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'from must be a valid date in YYYY-MM-DD format.'
                }
            });
        }

        // Validate the ending date
        if (to !== undefined && !isValidFilterDate(to)) {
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
                where.movementDate.gte = getWibBoundary(from);
            }

            if (to !== undefined) {
                const nextDate = new Date(`${to}T00:00:00.000Z`);

                nextDate.setUTCDate(nextDate.getUTCDate() + 1);

                const nextDateKey = toDateString(nextDate);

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
        next(error);
    }
};

// Handle POST /stock-movements/in
const recordIncomingStock = async (req, res, next) => {
    try {
        // Get the authenticated user's ID from the session
        const userId = req.session.userId;

        // Make sure the request body is a valid object
        if (
            !req.body ||
            typeof req.body !== 'object' ||
            Array.isArray(req.body)
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Invalid request body.'
                }
            });
        }

        // Only allow fields defined by the API contract
        const allowedFields = [
            'itemId',
            'batchCode',
            'arrivalDate',
            'expiryDate',
            'quantity',
            'notes',
            'requestKey'
        ];

        const unknownFields = Object.keys(req.body).filter(
            field => !allowedFields.includes(field)
        );

        if (unknownFields.length > 0) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Unknown field in request body.'
                }
            });
        }

        // Extract the incoming stock data
        const {
            itemId,
            batchCode,
            arrivalDate,
            expiryDate,
            quantity,
            notes,
            requestKey
        } = req.body;

        // Validate the item ID
        if (
            !Number.isSafeInteger(itemId) ||
            itemId <= 0
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'itemId must be a positive integer.'
                }
            });
        }

        // Validate the batch code
        if (
            typeof batchCode !== 'string' ||
            batchCode.trim().length === 0 ||
            batchCode.length > 100
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'batchCode must be a non-empty string with at most 100 characters.'
                }
            });
        }

        // Validate the arrival date
        if (!isValidDate(arrivalDate)) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'arrivalDate must be a valid date in YYYY-MM-DD format.'
                }
            });
        }

        // Validate the optional expiry date
        if (
            expiryDate !== undefined &&
            expiryDate !== null &&
            !isValidDate(expiryDate)
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'expiryDate must be null or a valid date in YYYY-MM-DD format.'
                }
            });
        }

        // Validate the decimal quantity format
        if (
            typeof quantity !== 'string' ||
            !/^(0|[1-9]\d{0,10})(\.\d{1,3})?$/.test(quantity)
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'quantity must be a positive decimal string with at most 3 decimal places.'
                }
            });
        }

        // Convert the quantity into thousandths for exact comparison
        const quantityMilliUnits = decimalToMilliUnits(quantity);

        // Quantity must be greater than zero
        if (quantityMilliUnits <= 0n) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'quantity must be greater than zero.'
                }
            });
        }

        // Normalize quantity to exactly three decimal places
        const normalizedQuantity = milliUnitsToDecimal(
            quantityMilliUnits
        );

        // Validate the optional notes
        if (
            notes !== undefined &&
            notes !== null &&
            typeof notes !== 'string'
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'notes must be a string or null.'
                }
            });
        }

        // Validate the idempotency request key
        if (
            typeof requestKey !== 'string' ||
            requestKey.length > 100 ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestKey)
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'requestKey must be a valid UUID.'
                }
            });
        }

        // Normalize optional notes
        const normalizedNotes = notes === undefined || notes === null
            ? null
            : notes.trim();

        // Get today's operational date in WIB
        const today = getOperationalDate();

        // Validate arrival and expiry date relationship
        if (expiryDate && expiryDate < arrivalDate) {
            return res.status(422).json({
                error: {
                    code: 'BATCH_NOT_ELIGIBLE',
                    message: 'expiryDate cannot be earlier than arrivalDate.'
                }
            });
        }

        // Reject future arrival dates
        if (arrivalDate > today) {
            return res.status(422).json({
                error: {
                    code: 'BATCH_NOT_ELIGIBLE',
                    message: 'arrivalDate cannot be in the future.'
                }
            });
        }

        // Reject batches that are already expired
        if (expiryDate && expiryDate < today) {
            return res.status(422).json({
                error: {
                    code: 'BATCH_NOT_ELIGIBLE',
                    message: 'An expired batch cannot be received as normal incoming stock.'
                }
            });
        }

        // Convert date strings into UTC date objects for Prisma
        const arrivalDateObject = new Date(
            `${arrivalDate}T00:00:00.000Z`
        );

        const expiryDateObject = expiryDate
            ? new Date(`${expiryDate}T00:00:00.000Z`)
            : null;

        // Perform the entire incoming stock operation in one transaction
        const result = await prisma.$transaction(async (tx) => {

            // Acquire a global transaction-level lock for this request key
            await tx.$queryRaw`
    SELECT pg_advisory_xact_lock(
        hashtextextended(${requestKey}, 0)
    ) IS NULL AS locked
`;

            // Lock the item row before reading or modifying its batches
            const lockedItems = await tx.$queryRaw`
                SELECT id
                FROM items
                WHERE id = ${itemId}
                FOR UPDATE
            `;

            // Check whether the item exists
            if (lockedItems.length === 0) {
                return {
                    statusCode: 404,
                    error: {
                        code: 'NOT_FOUND',
                        message: 'Item not found.'
                    }
                };
            }

            // Get the item's information
            const item = await tx.item.findUnique({
                where: {
                    id: itemId
                },
                select: {
                    id: true,
                    unit: true,
                    isActive: true,
                    expiryRequired: true
                }
            });

            // Reject inactive items
            if (!item.isActive) {
                return {
                    statusCode: 422,
                    error: {
                        code: 'INVALID_STATE',
                        message: 'Incoming stock cannot be recorded for an inactive item.'
                    }
                };
            }

            // Check whether the item requires an expiry date
            if (item.expiryRequired && !expiryDate) {
                return {
                    statusCode: 422,
                    error: {
                        code: 'BATCH_NOT_ELIGIBLE',
                        message: 'expiryDate is required for this item.'
                    }
                };
            }

            // Search for previous movements using this request key
            const existingMovements = await tx.stockMovement.findMany({
                where: {
                    requestKey
                },
                include: {
                    batch: true
                }
            });

            // Handle a previously processed request
            if (existingMovements.length > 0) {

                // An incoming stock request must correspond to exactly one movement
                const existingMovement = existingMovements.length === 1
                    ? existingMovements[0]
                    : null;

                if (existingMovement) {
                    // Lock the original batch before preparing the replay response
                    await tx.$queryRaw`
                        SELECT id
                        FROM batches
                        WHERE id = ${existingMovement.batchId}
                        FOR UPDATE
                    `;
                }

                // Compare every relevant field with the original request
                const isIdentical =
                    existingMovement !== null &&
                    existingMovement.userId === userId &&
                    existingMovement.type === 'in' &&
                    existingMovement.batch.itemId === itemId &&
                    existingMovement.batch.batchCode === batchCode.trim() &&
                    toDateString(existingMovement.batch.arrivalDate) === arrivalDate &&
                    (
                        existingMovement.batch.expiryDate
                            ? toDateString(existingMovement.batch.expiryDate)
                            : null
                    ) === (expiryDate || null) &&
                    existingMovement.quantity.toFixed(3) === normalizedQuantity &&
                    existingMovement.notes === normalizedNotes;

                // Reject reuse of the same key for a different operation
                if (!isIdentical) {
                    return {
                        statusCode: 409,
                        error: {
                            code: 'IDEMPOTENCY_CONFLICT',
                            message: 'This requestKey has already been used for a different operation.'
                        }
                    };
                }

                // Read current batch balances for the replay response
                const currentBatches = await tx.batch.findMany({
                    where: {
                        itemId
                    },
                    select: {
                        remainingQty: true,
                        arrivalDate: true,
                        expiryDate: true,
                        state: true
                    }
                });

                // Calculate the current physical and usable stock
                const stock = calculateItemStock(
                    currentBatches,
                    item,
                    today
                );

                // Return the original movement with current stock balances
                return {
                    statusCode: 200,
                    data: {
                        requestKey,
                        itemId,
                        type: 'in',
                        quantity: normalizedQuantity,
                        unit: item.unit,
                        movements: [
                            {
                                id: existingMovement.id,
                                batchId: existingMovement.batchId,
                                quantity: existingMovement.quantity.toFixed(3)
                            }
                        ],
                        physicalQty: stock.physicalQty,
                        usableQty: stock.usableQty,
                        replayed: true
                    }
                };
            }

            // Find an existing batch with the same item and batch code
            const existingBatch = await tx.batch.findUnique({
                where: {
                    itemId_batchCode: {
                        itemId,
                        batchCode: batchCode.trim()
                    }
                }
            });

            let batch;

            if (existingBatch) {
                // Lock the existing batch before checking its metadata
                await tx.$queryRaw`
                    SELECT id
                    FROM batches
                    WHERE id = ${existingBatch.id}
                    FOR UPDATE
                `;

                // Existing batch metadata must match the incoming request
                const sameMetadata =
                    toDateString(existingBatch.arrivalDate) === arrivalDate &&
                    (
                        existingBatch.expiryDate
                            ? toDateString(existingBatch.expiryDate)
                            : null
                    ) === (expiryDate || null);

                // Reject attempts to reuse a batch code with different dates
                if (!sameMetadata) {
                    return {
                        statusCode: 409,
                        error: {
                            code: 'DUPLICATE_BATCH',
                            message: 'The batch code already exists with different date metadata.'
                        }
                    };
                }

                batch = existingBatch;

            } else {
                // A newly created batch must have today's operational date
                if (arrivalDate !== today) {
                    return {
                        statusCode: 422,
                        error: {
                            code: 'BATCH_NOT_ELIGIBLE',
                            message: 'A new batch must use the current operational date as arrivalDate.'
                        }
                    };
                }

                // Create the batch with zero balances
                // The database trigger updates balances after movement insertion
                batch = await tx.batch.create({
                    data: {
                        itemId,
                        batchCode: batchCode.trim(),
                        initialQty: '0.000',
                        remainingQty: '0.000',
                        arrivalDate: arrivalDateObject,
                        expiryDate: expiryDateObject
                    }
                });
            }

            // Insert the incoming stock movement
            // The PostgreSQL trigger updates initialQty and remainingQty automatically
            const movement = await tx.stockMovement.create({
                data: {
                    batchId: batch.id,
                    userId,
                    type: 'in',
                    quantity: normalizedQuantity,
                    notes: normalizedNotes,
                    requestKey
                }
            });

            // Read the item's batches after the database trigger has run
            const updatedBatches = await tx.batch.findMany({
                where: {
                    itemId
                },
                select: {
                    remainingQty: true,
                    arrivalDate: true,
                    expiryDate: true,
                    state: true
                }
            });

            // Calculate the updated physical and usable stock
            const stock = calculateItemStock(
                updatedBatches,
                item,
                today
            );

            // Return the newly created movement
            return {
                statusCode: 201,
                data: {
                    requestKey,
                    itemId,
                    type: 'in',
                    quantity: normalizedQuantity,
                    unit: item.unit,
                    movements: [
                        {
                            id: movement.id,
                            batchId: batch.id,
                            quantity: movement.quantity.toFixed(3)
                        }
                    ],
                    physicalQty: stock.physicalQty,
                    usableQty: stock.usableQty
                }
            };
        });

        // Return a structured error when the transaction detects a conflict
        if (result.error) {
            return res.status(result.statusCode).json({
                error: result.error
            });
        }

        // Return the successful transaction response
        return res.status(result.statusCode).json({
            data: result.data
        });

    } catch (error) {
        // Pass unexpected errors to Express error handling
        next(error);
    }
};

// Handle POST /stock-movements/out
const recordOutgoingStock = async (req, res, next) => {
    try {
        const userId = req.session.userId;

        if (
            !req.body ||
            typeof req.body !== 'object' ||
            Array.isArray(req.body)
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Invalid request body.'
                }
            });
        }

        const allowedFields = [
            'itemId',
            'flockId',
            'quantity',
            'notes',
            'requestKey'
        ];

        const unknownFields = Object.keys(req.body).filter(
            field => !allowedFields.includes(field)
        );

        if (unknownFields.length > 0) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Unknown field in request body.'
                }
            });
        }

        const {
            itemId,
            flockId,
            quantity,
            notes,
            requestKey
        } = req.body;

        if (!Number.isSafeInteger(itemId) || itemId <= 0) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'itemId must be a positive integer.'
                }
            });
        }

        const hasFlockId = flockId !== undefined && flockId !== null;
        if (hasFlockId && (!Number.isSafeInteger(flockId) || flockId <= 0)) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'flockId must be null or a positive integer.'
                }
            });
        }

        if (
            typeof quantity !== 'string' ||
            !/^(0|[1-9]\d{0,10})(\.\d{1,3})?$/.test(quantity)
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'quantity must be a positive decimal string with at most 3 decimal places.'
                }
            });
        }

        const requestedMilliUnits = decimalToMilliUnits(quantity);
        if (requestedMilliUnits <= 0n) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'quantity must be greater than zero.'
                }
            });
        }

        const normalizedQuantity = milliUnitsToDecimal(requestedMilliUnits);

        if (notes !== undefined && notes !== null && typeof notes !== 'string') {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'notes must be a string or null.'
                }
            });
        }

        if (
            typeof requestKey !== 'string' ||
            requestKey.length > 100 ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestKey)
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'requestKey must be a valid UUID.'
                }
            });
        }

        const normalizedFlockId = hasFlockId ? flockId : null;
        const normalizedNotes = notes === undefined || notes === null
            ? null
            : notes.trim();
        const today = getOperationalDate();

        const result = await prisma.$transaction(async (tx) => {
            await tx.$queryRaw`
                SELECT pg_advisory_xact_lock(
                    hashtextextended(${requestKey}, 0)
                ) IS NULL AS locked
            `;

            const lockedItems = await tx.$queryRaw`
                SELECT id
                FROM items
                WHERE id = ${itemId}
                FOR UPDATE
            `;

            if (lockedItems.length === 0) {
                return {
                    statusCode: 404,
                    error: {
                        code: 'NOT_FOUND',
                        message: 'Item not found.'
                    }
                };
            }

            const item = await tx.item.findUnique({
                where: { id: itemId },
                select: {
                    id: true,
                    category: true,
                    unit: true,
                    isActive: true,
                    expiryRequired: true
                }
            });

            if (!item.isActive) {
                return {
                    statusCode: 422,
                    error: {
                        code: 'INVALID_STATE',
                        message: 'Outgoing stock cannot be recorded for an inactive item.'
                    }
                };
            }

            if (item.category === 'feed' && normalizedFlockId === null) {
                return {
                    statusCode: 422,
                    error: {
                        code: 'INVALID_INPUT',
                        message: 'flockId is required for feed items.'
                    }
                };
            }

            if (normalizedFlockId !== null) {
                const flock = await tx.flock.findUnique({
                    where: { id: normalizedFlockId },
                    select: {
                        id: true,
                        isActive: true
                    }
                });

                if (!flock) {
                    return {
                        statusCode: 404,
                        error: {
                            code: 'NOT_FOUND',
                            message: 'Flock not found.'
                        }
                    };
                }

                if (!flock.isActive) {
                    return {
                        statusCode: 422,
                        error: {
                            code: 'INVALID_STATE',
                            message: 'Outgoing stock cannot be assigned to an inactive flock.'
                        }
                    };
                }
            }

            const existingMovements = await tx.stockMovement.findMany({
                where: { requestKey },
                orderBy: { id: 'asc' },
                include: {
                    batch: {
                        select: {
                            id: true,
                            itemId: true
                        }
                    }
                }
            });

            if (existingMovements.length > 0) {
                const existingBatchIds = [...new Set(
                    existingMovements.map(m => m.batchId)
                )].sort((a, b) => a - b);

                for (const batchId of existingBatchIds) {
                    await tx.$queryRaw`
                        SELECT id
                        FROM batches
                        WHERE id = ${batchId}
                        FOR UPDATE
                    `;
                }

                let totalExistingMilliUnits = 0n;
                const allIdentical = existingMovements.every((m) => {
                    totalExistingMilliUnits += decimalToMilliUnits(m.quantity);
                    return (
                        m.userId === userId &&
                        m.type === 'out' &&
                        m.batch.itemId === itemId &&
                        m.flockId === normalizedFlockId &&
                        m.notes === normalizedNotes
                    );
                });

                if (!allIdentical || totalExistingMilliUnits !== requestedMilliUnits) {
                    return {
                        statusCode: 409,
                        error: {
                            code: 'IDEMPOTENCY_CONFLICT',
                            message: 'This requestKey has already been used for a different operation.'
                        }
                    };
                }

                const currentBatches = await tx.batch.findMany({
                    where: { itemId },
                    select: {
                        remainingQty: true,
                        arrivalDate: true,
                        expiryDate: true,
                        state: true
                    }
                });

                const stock = calculateItemStock(currentBatches, item, today);

                return {
                    statusCode: 200,
                    data: {
                        requestKey,
                        itemId,
                        type: 'out',
                        quantity: normalizedQuantity,
                        unit: item.unit,
                        movements: existingMovements.map(m => ({
                            id: m.id,
                            batchId: m.batchId,
                            quantity: m.quantity.toFixed(3)
                        })),
                        physicalQty: stock.physicalQty,
                        usableQty: stock.usableQty,
                        replayed: true
                    }
                };
            }

            const allItemBatches = await tx.batch.findMany({
                where: { itemId },
                select: {
                    id: true,
                    remainingQty: true,
                    arrivalDate: true,
                    expiryDate: true,
                    state: true
                }
            });

            const batchIdsToLock = allItemBatches
                .map(b => b.id)
                .sort((a, b) => a - b);

            for (const batchId of batchIdsToLock) {
                await tx.$queryRaw`
                    SELECT id
                    FROM batches
                    WHERE id = ${batchId}
                    FOR UPDATE
                `;
            }

            const eligibleBatches = allItemBatches
                .filter((batch) => {
                    const remaining = decimalToMilliUnits(batch.remainingQty);
                    if (batch.state !== 'available' || remaining <= 0n) {
                        return false;
                    }

                    const arrivalStr = toDateString(batch.arrivalDate);
                    if (arrivalStr > today) {
                        return false;
                    }

                    if (batch.expiryDate) {
                        const expiryStr = toDateString(batch.expiryDate);
                        return expiryStr >= today;
                    }

                    return !item.expiryRequired;
                })
                .sort((a, b) => {
                    const aExpiry = a.expiryDate ? toDateString(a.expiryDate) : null;
                    const bExpiry = b.expiryDate ? toDateString(b.expiryDate) : null;

                    if (aExpiry !== bExpiry) {
                        if (aExpiry === null) return 1;
                        if (bExpiry === null) return -1;
                        return aExpiry < bExpiry ? -1 : 1;
                    }

                    const aArrival = toDateString(a.arrivalDate);
                    const bArrival = toDateString(b.arrivalDate);
                    if (aArrival !== bArrival) {
                        return aArrival < bArrival ? -1 : 1;
                    }

                    return a.id - b.id;
                });

            let availableMilliUnits = 0n;
            for (const batch of eligibleBatches) {
                availableMilliUnits += decimalToMilliUnits(batch.remainingQty);
            }

            if (availableMilliUnits < requestedMilliUnits) {
                return {
                    statusCode: 409,
                    error: {
                        code: 'INSUFFICIENT_STOCK',
                        message: 'Insufficient usable stock for FEFO allocation.'
                    }
                };
            }

            let remainingToAllocate = requestedMilliUnits;
            const createdMovements = [];

            // Database trigger updates Batch.remainingQty automatically on movement insert
            for (const batch of eligibleBatches) {
                if (remainingToAllocate <= 0n) {
                    break;
                }

                const batchRemaining = decimalToMilliUnits(batch.remainingQty);
                const takeMilliUnits = batchRemaining < remainingToAllocate
                    ? batchRemaining
                    : remainingToAllocate;

                const movement = await tx.stockMovement.create({
                    data: {
                        batchId: batch.id,
                        flockId: normalizedFlockId,
                        userId,
                        type: 'out',
                        quantity: milliUnitsToDecimal(takeMilliUnits),
                        notes: normalizedNotes,
                        requestKey
                    }
                });

                createdMovements.push({
                    id: movement.id,
                    batchId: batch.id,
                    quantity: movement.quantity.toFixed(3)
                });

                remainingToAllocate -= takeMilliUnits;
            }

            const updatedBatches = await tx.batch.findMany({
                where: { itemId },
                select: {
                    remainingQty: true,
                    arrivalDate: true,
                    expiryDate: true,
                    state: true
                }
            });

            const stock = calculateItemStock(updatedBatches, item, today);

            return {
                statusCode: 201,
                data: {
                    requestKey,
                    itemId,
                    type: 'out',
                    quantity: normalizedQuantity,
                    unit: item.unit,
                    movements: createdMovements,
                    physicalQty: stock.physicalQty,
                    usableQty: stock.usableQty
                }
            };
        });

        if (result.error) {
            return res.status(result.statusCode).json({
                error: result.error
            });
        }

        return res.status(result.statusCode).json({
            data: result.data
        });
    } catch (error) {
        next(error);
    }
};

// Handle POST /stock-movements/adjust
const recordStockAdjustment = async (req, res, next) => {
    try {
        const userId = req.session.userId;

        if (
            !req.body ||
            typeof req.body !== 'object' ||
            Array.isArray(req.body)
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Invalid request body.'
                }
            });
        }

        const allowedFields = [
            'batchId',
            'type',
            'quantity',
            'notes',
            'requestKey'
        ];

        const unknownFields = Object.keys(req.body).filter(
            field => !allowedFields.includes(field)
        );

        if (unknownFields.length > 0) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Unknown field in request body.'
                }
            });
        }

        const {
            batchId,
            type,
            quantity,
            notes,
            requestKey
        } = req.body;

        if (!Number.isSafeInteger(batchId) || batchId <= 0) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'batchId must be a positive integer.'
                }
            });
        }

        const allowedAdjustTypes = ['adjust_in', 'adjust_out', 'disposal'];
        if (typeof type !== 'string' || !allowedAdjustTypes.includes(type)) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'type must be one of adjust_in, adjust_out, or disposal.'
                }
            });
        }

        if (
            typeof quantity !== 'string' ||
            !/^(0|[1-9]\d{0,10})(\.\d{1,3})?$/.test(quantity)
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'quantity must be a positive decimal string with at most 3 decimal places.'
                }
            });
        }

        const quantityMilliUnits = decimalToMilliUnits(quantity);
        if (quantityMilliUnits <= 0n) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'quantity must be greater than zero.'
                }
            });
        }

        const normalizedQuantity = milliUnitsToDecimal(quantityMilliUnits);

        if (typeof notes !== 'string' || notes.trim().length === 0) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'notes is required and must be a non-empty string.'
                }
            });
        }

        if (
            typeof requestKey !== 'string' ||
            requestKey.length > 100 ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestKey)
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'requestKey must be a valid UUID.'
                }
            });
        }

        const normalizedNotes = notes.trim();
        const today = getOperationalDate();

        const result = await prisma.$transaction(async (tx) => {
            await tx.$queryRaw`
                SELECT pg_advisory_xact_lock(
                    hashtextextended(${requestKey}, 0)
                ) IS NULL AS locked
            `;

            const targetBatchLookup = await tx.batch.findUnique({
                where: { id: batchId },
                select: {
                    id: true,
                    itemId: true
                }
            });

            if (!targetBatchLookup) {
                return {
                    statusCode: 404,
                    error: {
                        code: 'NOT_FOUND',
                        message: 'Batch not found.'
                    }
                };
            }

            await tx.$queryRaw`
                SELECT id
                FROM items
                WHERE id = ${targetBatchLookup.itemId}
                FOR UPDATE
            `;

            await tx.$queryRaw`
                SELECT id
                FROM batches
                WHERE id = ${batchId}
                FOR UPDATE
            `;

            const batch = await tx.batch.findUnique({
                where: { id: batchId },
                include: {
                    item: {
                        select: {
                            id: true,
                            unit: true,
                            isActive: true,
                            expiryRequired: true
                        }
                    }
                }
            });

            const existingMovements = await tx.stockMovement.findMany({
                where: { requestKey },
                orderBy: { id: 'asc' }
            });

            if (existingMovements.length > 0) {
                const existingMovement = existingMovements.length === 1
                    ? existingMovements[0]
                    : null;

                const isIdentical =
                    existingMovement !== null &&
                    existingMovement.userId === userId &&
                    existingMovement.type === type &&
                    existingMovement.batchId === batchId &&
                    existingMovement.flockId === null &&
                    existingMovement.quantity.toFixed(3) === normalizedQuantity &&
                    existingMovement.notes === normalizedNotes;

                if (!isIdentical) {
                    return {
                        statusCode: 409,
                        error: {
                            code: 'IDEMPOTENCY_CONFLICT',
                            message: 'This requestKey has already been used for a different operation.'
                        }
                    };
                }

                const currentBatches = await tx.batch.findMany({
                    where: { itemId: batch.itemId },
                    select: {
                        remainingQty: true,
                        arrivalDate: true,
                        expiryDate: true,
                        state: true
                    }
                });

                const stock = calculateItemStock(currentBatches, batch.item, today);

                return {
                    statusCode: 200,
                    data: {
                        requestKey,
                        itemId: batch.itemId,
                        type,
                        quantity: normalizedQuantity,
                        unit: batch.item.unit,
                        movements: [
                            {
                                id: existingMovement.id,
                                batchId: existingMovement.batchId,
                                quantity: existingMovement.quantity.toFixed(3)
                            }
                        ],
                        physicalQty: stock.physicalQty,
                        usableQty: stock.usableQty,
                        replayed: true
                    }
                };
            }

            const currentRemainingMilliUnits = decimalToMilliUnits(batch.remainingQty);
            const deltaMilliUnits = type === 'adjust_in'
                ? quantityMilliUnits
                : -quantityMilliUnits;

            if (currentRemainingMilliUnits + deltaMilliUnits < 0n) {
                return {
                    statusCode: 409,
                    error: {
                        code: 'INSUFFICIENT_STOCK',
                        message: 'Adjustment exceeds available batch quantity.'
                    }
                };
            }

            // Database trigger updates Batch.remainingQty automatically upon movement insert
            const movement = await tx.stockMovement.create({
                data: {
                    batchId: batch.id,
                    flockId: null,
                    userId,
                    type,
                    quantity: normalizedQuantity,
                    notes: normalizedNotes,
                    requestKey
                }
            });

            const updatedBatches = await tx.batch.findMany({
                where: { itemId: batch.itemId },
                select: {
                    remainingQty: true,
                    arrivalDate: true,
                    expiryDate: true,
                    state: true
                }
            });

            const stock = calculateItemStock(updatedBatches, batch.item, today);

            return {
                statusCode: 201,
                data: {
                    requestKey,
                    itemId: batch.itemId,
                    type,
                    quantity: normalizedQuantity,
                    unit: batch.item.unit,
                    movements: [
                        {
                            id: movement.id,
                            batchId: movement.batchId,
                            quantity: movement.quantity.toFixed(3)
                        }
                    ],
                    physicalQty: stock.physicalQty,
                    usableQty: stock.usableQty
                }
            };
        });

        if (result.error) {
            return res.status(result.statusCode).json({
                error: result.error
            });
        }

        return res.status(result.statusCode).json({
            data: result.data
        });
    } catch (error) {
        next(error);
    }
};

// Export stock movement controller functions
module.exports = {
    getStockMovements,
    recordIncomingStock,
    recordOutgoingStock,
    recordStockAdjustment
};
