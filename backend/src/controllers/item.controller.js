// Import Prisma database connection
const prisma = require('../lib/prisma');


// Handle GET /items
const getItems = async (req, res, next) => {
    try {
        // Get query parameters from the request URL
        const {
            category,
            isActive,
            q,
            lowStock,
            page = '1',
            limit = '20'
        } = req.query;

        // Available item categories
        const validCategories = [
            'feed',
            'vitamin',
            'medication',
            'disinfectant',
            'equipment'
        ];

        // Validate pagination parameters
        if (
            typeof page !== 'string' ||
            typeof limit !== 'string' ||
            !/^[1-9]\d*$/.test(page) ||
            !/^[1-9]\d*$/.test(limit) ||
            Number(limit) > 100
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Invalid page or limit. Limit must be between 1 and 100.'
                }
            });
        }

        // Validate category filter
        if (
            category !== undefined &&
            (typeof category !== 'string' ||
            !validCategories.includes(category))
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Invalid item category.'
                }
            });
        }

        // Validate active status filter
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

        // Validate low stock filter
        if (
            lowStock !== undefined &&
            lowStock !== 'true' &&
            lowStock !== 'false'
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'lowStock must be true or false.'
                }
            });
        }

        // Validate search parameter
        if (q !== undefined && typeof q !== 'string') {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Search query must be a string.'
                }
            });
        }

        // Convert pagination parameters into numbers
        const pageNumber = Number(page);
        const limitNumber = Number(limit);

        // Prepare database filters
        const where = {};

        // Apply category filter
        if (category) {
            where.category = category;
        }

        // Apply active status filter
        if (isActive !== undefined) {
            where.isActive = isActive === 'true';
        }

        // Apply name search filter
        if (q && q.trim()) {
            where.name = {
                contains: q.trim(),
                mode: 'insensitive'
            };
        }

        // Get today's date according to the Asia/Jakarta timezone
        const dateParts = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Jakarta',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
        }).formatToParts(new Date());

        const today = `${dateParts.find(part => part.type === 'year').value}-${dateParts.find(part => part.type === 'month').value}-${dateParts.find(part => part.type === 'day').value}`;

        // Convert a database date into YYYY-MM-DD format
        const getDateKey = (date) => {
            return date.toISOString().slice(0, 10);
        };

        // Convert a Decimal quantity into an exact integer
        // using three decimal places
        const toMilliUnits = (quantity) => {
            return BigInt(quantity.toFixed(3).replace('.', ''));
        };

        // Convert an integer quantity back into a decimal string
        const formatQuantity = (quantity) => {
            const whole = quantity / 1000n;
            const fraction = (quantity % 1000n).toString().padStart(3, '0');

            return `${whole}.${fraction}`;
        };

        // Get matching items and their positive-stock batches
        const items = await prisma.item.findMany({
            where,
            orderBy: {
                id: 'asc'
            },
            include: {
                batches: {
                    where: {
                        remainingQty: {
                            gt: 0
                        }
                    },
                    select: {
                        remainingQty: true,
                        arrivalDate: true,
                        expiryDate: true,
                        state: true
                    }
                }
            }
        });

        // Calculate stock balances for every item
        const calculatedItems = items.map(item => {
            // Start all stock balances at zero
            let physicalQty = 0n;
            let usableQty = 0n;

            // Examine each batch belonging to this item
            for (const batch of item.batches) {
                const batchQty = toMilliUnits(batch.remainingQty);

                // Add positive batch stock to physical stock
                physicalQty += batchQty;

                // Check whether the batch has arrived
                const hasArrived =
                    getDateKey(batch.arrivalDate) <= today;

                // Check whether the batch has not expired
                const isNotExpired =
                    batch.expiryDate === null
                        ? !item.expiryRequired
                        : getDateKey(batch.expiryDate) >= today;

                // A batch is usable only when all eligibility
                // conditions are satisfied
                const isUsable =
                    batch.state === 'available' &&
                    hasArrived &&
                    isNotExpired;

                // Add eligible stock to usable stock
                if (isUsable) {
                    usableQty += batchQty;
                }
            }

            // Calculate blocked stock
            const blockedQty = physicalQty - usableQty;

            // Check whether an active item is low on stock
            const isLowStock =
                item.isActive &&
                usableQty <= toMilliUnits(item.minStockAlert);

            // Return item information with calculated balances
            const {
                batches,
                ...itemData
            } = item;

            return {
                ...itemData,
                physicalQty: formatQuantity(physicalQty),
                usableQty: formatQuantity(usableQty),
                blockedQty: formatQuantity(blockedQty),
                lowStock: isLowStock
            };
        });

        // Apply low stock filter after calculating stock balances
        const filteredItems = lowStock === undefined
            ? calculatedItems
            : calculatedItems.filter(item =>
                item.lowStock === (lowStock === 'true')
            );

        // Calculate total matching items
        const total = filteredItems.length;

        // Calculate pagination position
        const skip = (pageNumber - 1) * limitNumber;

        // Get the requested page
        const paginatedItems = filteredItems.slice(
            skip,
            skip + limitNumber
        );

        // Return items and pagination metadata
        return res.status(200).json({
            data: paginatedItems,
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

// Handle GET /items/:id
const getItemById = async (req, res, next) => {
    try {
        // Get the item ID from the URL parameter
        const { id } = req.params;

        // Validate the item ID
        if (!/^[1-9]\d*$/.test(id)) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Invalid item ID.'
                }
            });
        }

        // Convert the item ID into a number
        const itemId = Number(id);

        // Get today's date according to the Asia/Jakarta timezone
        const dateParts = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Jakarta',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
        }).formatToParts(new Date());

        const today = `${dateParts.find(part => part.type === 'year').value}-${dateParts.find(part => part.type === 'month').value}-${dateParts.find(part => part.type === 'day').value}`;

        // Convert a database date into YYYY-MM-DD format
        const getDateKey = (date) => {
            return date.toISOString().slice(0, 10);
        };

        // Convert a Decimal quantity into an exact integer
        // using three decimal places
        const toMilliUnits = (quantity) => {
            return BigInt(quantity.toFixed(3).replace('.', ''));
        };

        // Convert an integer quantity back into a decimal string
        const formatQuantity = (quantity) => {
            const whole = quantity / 1000n;
            const fraction = (quantity % 1000n).toString().padStart(3, '0');

            return `${whole}.${fraction}`;
        };

        // Find the item and its related supplier and batches
        const item = await prisma.item.findUnique({
            where: {
                id: itemId
            },
            include: {
                supplier: {
                    select: {
                        id: true,
                        name: true,
                        contact: true,
                        address: true,
                        isActive: true
                    }
                },
                batches: {
                    where: {
                        remainingQty: {
                            gt: 0
                        }
                    },
                    select: {
                        remainingQty: true,
                        arrivalDate: true,
                        expiryDate: true,
                        state: true
                    }
                }
            }
        });

        // Return 404 if the item does not exist
        if (!item) {
            return res.status(404).json({
                error: {
                    code: 'NOT_FOUND',
                    message: 'Item not found.'
                }
            });
        }

        // Start all stock balances at zero
        let physicalQty = 0n;
        let usableQty = 0n;

        // Examine each batch belonging to this item
        for (const batch of item.batches) {
            const batchQty = toMilliUnits(batch.remainingQty);

            // Add positive batch stock to physical stock
            physicalQty += batchQty;

            // Check whether the batch has arrived
            const hasArrived =
                getDateKey(batch.arrivalDate) <= today;

            // Check whether the batch has not expired
            const isNotExpired =
                batch.expiryDate === null
                    ? !item.expiryRequired
                    : getDateKey(batch.expiryDate) >= today;

            // A batch is usable only when all eligibility
            // conditions are satisfied
            const isUsable =
                batch.state === 'available' &&
                hasArrived &&
                isNotExpired;

            // Add eligible stock to usable stock
            if (isUsable) {
                usableQty += batchQty;
            }
        }

        // Calculate blocked stock
        const blockedQty = physicalQty - usableQty;

        // Check whether the item is low on stock
        const isLowStock =
            item.isActive &&
            usableQty <= toMilliUnits(item.minStockAlert);

        // Remove batches from the item response
        // because this endpoint only returns item details
        const {
            batches,
            ...itemData
        } = item;

        // Return the item details with calculated stock balances
        return res.status(200).json({
            data: {
                ...itemData,
                physicalQty: formatQuantity(physicalQty),
                usableQty: formatQuantity(usableQty),
                blockedQty: formatQuantity(blockedQty),
                lowStock: isLowStock
            }
        });

    } catch (error) {
        // Pass unexpected errors to Express error handling
        next(error);
    }
};

// Export item controller
module.exports = {
    getItems,
    getItemById
};