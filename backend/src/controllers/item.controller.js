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

// Handle POST /items
const createItem = async (req, res, next) => {
    try {
        // Get the submitted data from the request body
        const {
            name,
            category,
            unit,
            supplierId,
            minStockAlert,
            pricePerUnit,
            leadTimeDays,
            expiryRequired,
            isActive
        } = req.body;

        // Make sure the request body is a valid JSON object
        if (
            !req.body ||
            typeof req.body !== 'object' ||
            Array.isArray(req.body)
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Request body must be a JSON object.'
                }
            });
        }

        // List all fields allowed by this endpoint
        const allowedFields = [
            'name',
            'category',
            'unit',
            'supplierId',
            'minStockAlert',
            'pricePerUnit',
            'leadTimeDays',
            'expiryRequired',
            'isActive'
        ];

        // Reject fields that are not part of the API contract
        const unknownFields = Object.keys(req.body).filter(
            field => !allowedFields.includes(field)
        );

        if (unknownFields.length > 0) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: `Unknown fields: ${unknownFields.join(', ')}.`
                }
            });
        }

        // Validate required name
        if (
            typeof name !== 'string' ||
            !name.trim() ||
            name.trim().length > 150
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Name is required and must not exceed 150 characters.'
                }
            });
        }

        // Validate required category
        const validCategories = [
            'feed',
            'vitamin',
            'medication',
            'disinfectant',
            'equipment'
        ];

        if (
            typeof category !== 'string' ||
            !validCategories.includes(category)
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Invalid item category.'
                }
            });
        }

        // Validate required unit
        if (
            typeof unit !== 'string' ||
            !unit.trim() ||
            unit.trim().length > 20
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Unit is required and must not exceed 20 characters.'
                }
            });
        }

        // Feed items must use kilograms
        if (category === 'feed' && unit.trim().toLowerCase() !== 'kg') {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Feed items must use kg as their unit.'
                }
            });
        }

        // Apply the default minimum stock alert
        const finalMinStockAlert =
            minStockAlert === undefined ? '0.000' : minStockAlert;

        // Validate the minimum stock alert
        if (
            typeof finalMinStockAlert !== 'string' ||
            !/^\d{1,11}(\.\d{1,3})?$/.test(finalMinStockAlert)
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'minStockAlert must be a nonnegative decimal with up to 3 decimal places.'
                }
            });
        }

        // Apply the default price
        const finalPricePerUnit =
            pricePerUnit === undefined ? null : pricePerUnit;

        // Validate the optional price
        if (
            finalPricePerUnit !== null &&
            (
                typeof finalPricePerUnit !== 'string' ||
                !/^\d{1,16}(\.\d{1,2})?$/.test(finalPricePerUnit)
            )
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'pricePerUnit must be null or a nonnegative decimal with up to 2 decimal places.'
                }
            });
        }

        // Apply the default supplier ID
        const finalSupplierId =
            supplierId === undefined ? null : supplierId;

        // Validate the optional supplier ID
        if (
            finalSupplierId !== null &&
            (
                !Number.isSafeInteger(finalSupplierId) ||
                finalSupplierId <= 0
            )
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'supplierId must be a positive integer or null.'
                }
            });
        }

        // Apply the default lead time
        const finalLeadTimeDays =
            leadTimeDays === undefined ? null : leadTimeDays;

        // Validate the optional lead time
        if (
            finalLeadTimeDays !== null &&
            (
                !Number.isInteger(finalLeadTimeDays) ||
                finalLeadTimeDays < 0 ||
                finalLeadTimeDays > 30
            )
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'leadTimeDays must be an integer between 0 and 30, or null.'
                }
            });
        }

        // Apply the default expiry requirement
        const finalExpiryRequired =
            expiryRequired === undefined ? false : expiryRequired;

        // Validate expiryRequired
        if (typeof finalExpiryRequired !== 'boolean') {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'expiryRequired must be true or false.'
                }
            });
        }

        // Apply the default active status
        const finalIsActive =
            isActive === undefined ? true : isActive;

        // Validate isActive
        if (typeof finalIsActive !== 'boolean') {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'isActive must be true or false.'
                }
            });
        }

        // Check whether the selected supplier exists and is active
        if (finalSupplierId !== null) {
            const supplier = await prisma.supplier.findUnique({
                where: {
                    id: finalSupplierId
                },
                select: {
                    id: true,
                    isActive: true
                }
            });

            // Reject suppliers that do not exist
            if (!supplier) {
                return res.status(404).json({
                    error: {
                        code: 'NOT_FOUND',
                        message: 'Supplier not found.'
                    }
                });
            }

            // Reject inactive suppliers
            if (!supplier.isActive) {
                return res.status(400).json({
                    error: {
                        code: 'INVALID_INPUT',
                        message: 'Cannot assign an inactive supplier.'
                    }
                });
            }
        }

        // Create the new item in the database
        const newItem = await prisma.item.create({
            data: {
                name: name.trim(),
                category,
                unit: unit.trim(),
                supplierId: finalSupplierId,
                minStockAlert: finalMinStockAlert,
                pricePerUnit: finalPricePerUnit,
                leadTimeDays: finalLeadTimeDays,
                expiryRequired: finalExpiryRequired,
                isActive: finalIsActive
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
                }
            }
        });

        // A newly created item has no batches, so all stock balances are zero
        const physicalQty = '0.000';
        const usableQty = '0.000';
        const blockedQty = '0.000';

        // An active item with zero stock is low-stock
        // when zero is less than or equal to its minimum stock alert
        const lowStock =
            newItem.isActive &&
            0n <= BigInt(newItem.minStockAlert.toFixed(3).replace('.', ''));

        // Return the newly created item
        return res.status(201).json({
            data: {
                id: newItem.id,
                supplierId: newItem.supplierId,
                name: newItem.name,
                category: newItem.category,
                unit: newItem.unit,
                minStockAlert: newItem.minStockAlert.toFixed(3),
                pricePerUnit: newItem.pricePerUnit
                    ? newItem.pricePerUnit.toFixed(2)
                    : null,
                leadTimeDays: newItem.leadTimeDays,
                expiryRequired: newItem.expiryRequired,
                isActive: newItem.isActive,
                supplier: newItem.supplier,
                physicalQty,
                usableQty,
                blockedQty,
                lowStock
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
    getItemById,
    createItem
};