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

// Handle PATCH /items/:id
const updateItem = async (req, res, next) => {
    try {
        // Get the item ID from the URL parameter
        const { id } = req.params;

        // Validate the item ID
        if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Invalid item ID.'
                }
            });
        }

        const itemId = Number(id);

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

        // Reject an empty request body
        if (Object.keys(req.body).length === 0) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'At least one field must be provided.'
                }
            });
        }

        // Find the existing item and its related records
        const existingItem = await prisma.item.findUnique({
            where: {
                id: itemId
            },
            include: {
                batches: {
                    select: {
                        id: true,
                        remainingQty: true,
                        expiryDate: true,
                        arrivalDate: true,
                        state: true,
                        movements: {
                            select: {
                                id: true
                            }
                        }
                    }
                },
                feedRules: {
                    select: {
                        id: true
                    }
                }
            }
        });

        // Return 404 if the item does not exist
        if (!existingItem) {
            return res.status(404).json({
                error: {
                    code: 'NOT_FOUND',
                    message: 'Item not found.'
                }
            });
        }

        // Get the submitted fields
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

        // Prepare the update data
        const updateData = {};

        // Validate and prepare the item name
        if (name !== undefined) {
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

            updateData.name = name.trim();
        }

        // Available item categories
        const validCategories = [
            'feed',
            'vitamin',
            'medication',
            'disinfectant',
            'equipment'
        ];

        // Validate the category
        if (category !== undefined) {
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

            updateData.category = category;
        }

        // Validate the unit
        if (unit !== undefined) {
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

            updateData.unit = unit.trim();
        }

        // Determine the final category and unit after the update
        const finalCategory = updateData.category ?? existingItem.category;
        const finalUnit = updateData.unit ?? existingItem.unit;

        // Feed items must always use kilograms
        if (
            finalCategory === 'feed' &&
            finalUnit.toLowerCase() !== 'kg'
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Feed items must use kg as their unit.'
                }
            });
        }

        // Check whether the item has batches, movements, or feed rules
        const hasBatchHistory = existingItem.batches.length > 0;

        const hasMovementHistory = existingItem.batches.some(
            batch => batch.movements.length > 0
        );

        const hasFeedRules = existingItem.feedRules.length > 0;

        // Check whether category or unit is actually changing
        const categoryChanged = finalCategory !== existingItem.category;
        const unitChanged = finalUnit !== existingItem.unit;

        // Do not change category or unit when history or feed rules exist
        if (
            (categoryChanged || unitChanged) &&
            (hasBatchHistory || hasMovementHistory || hasFeedRules)
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_STATE',
                    message: 'Category and unit cannot be changed because this item already has batches, stock movements, or feed rules.'
                }
            });
        }

        // Validate the supplier ID
        if (supplierId !== undefined) {
            if (
                supplierId !== null &&
                (
                    !Number.isSafeInteger(supplierId) ||
                    supplierId <= 0
                )
            ) {
                return res.status(400).json({
                    error: {
                        code: 'INVALID_INPUT',
                        message: 'supplierId must be a positive integer or null.'
                    }
                });
            }

            // Only check supplier eligibility when assigning a different supplier
            if (
                supplierId !== null &&
                supplierId !== existingItem.supplierId
            ) {
                const supplier = await prisma.supplier.findUnique({
                    where: {
                        id: supplierId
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

            updateData.supplierId = supplierId;
        }

        // Validate the minimum stock alert
        if (minStockAlert !== undefined) {
            if (
                typeof minStockAlert !== 'string' ||
                !/^\d{1,11}(\.\d{1,3})?$/.test(minStockAlert)
            ) {
                return res.status(400).json({
                    error: {
                        code: 'INVALID_INPUT',
                        message: 'minStockAlert must be a nonnegative decimal with up to 3 decimal places.'
                    }
                });
            }

            updateData.minStockAlert = minStockAlert;
        }

        // Validate the price per unit
        if (pricePerUnit !== undefined) {
            if (
                pricePerUnit !== null &&
                (
                    typeof pricePerUnit !== 'string' ||
                    !/^\d{1,16}(\.\d{1,2})?$/.test(pricePerUnit)
                )
            ) {
                return res.status(400).json({
                    error: {
                        code: 'INVALID_INPUT',
                        message: 'pricePerUnit must be null or a nonnegative decimal with up to 2 decimal places.'
                    }
                });
            }

            updateData.pricePerUnit = pricePerUnit;
        }

        // Validate the lead time
        if (leadTimeDays !== undefined) {
            if (
                leadTimeDays !== null &&
                (
                    !Number.isInteger(leadTimeDays) ||
                    leadTimeDays < 0 ||
                    leadTimeDays > 30
                )
            ) {
                return res.status(400).json({
                    error: {
                        code: 'INVALID_INPUT',
                        message: 'leadTimeDays must be an integer between 0 and 30, or null.'
                    }
                });
            }

            updateData.leadTimeDays = leadTimeDays;
        }

        // Validate the expiry requirement
        if (expiryRequired !== undefined) {
            if (typeof expiryRequired !== 'boolean') {
                return res.status(400).json({
                    error: {
                        code: 'INVALID_INPUT',
                        message: 'expiryRequired must be true or false.'
                    }
                });
            }

            // Check whether expiry tracking is being enabled
            if (expiryRequired && !existingItem.expiryRequired) {
                // Find batches that still have stock but no expiry date
                const conflictingBatch = existingItem.batches.find(
                    batch =>
                        batch.remainingQty.greaterThan(0) &&
                        batch.expiryDate === null
                );

                // Reject enabling expiry tracking when conflicting batches exist
                if (conflictingBatch) {
                    return res.status(400).json({
                        error: {
                            code: 'INVALID_STATE',
                            message: 'Cannot enable expiryRequired because a batch with remaining stock has no expiry date.'
                        }
                    });
                }
            }

            updateData.expiryRequired = expiryRequired;
        }

        // Validate the active status
        if (isActive !== undefined) {
            if (typeof isActive !== 'boolean') {
                return res.status(400).json({
                    error: {
                        code: 'INVALID_INPUT',
                        message: 'isActive must be true or false.'
                    }
                });
            }

            updateData.isActive = isActive;
        }

        // Update the item in the database
        const updatedItem = await prisma.item.update({
            where: {
                id: itemId
            },
            data: updateData,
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
        const toMilliUnits = (quantity) => {
            return BigInt(quantity.toFixed(3).replace('.', ''));
        };

        // Convert an integer quantity back into a decimal string
        const formatQuantity = (quantity) => {
            const whole = quantity / 1000n;
            const fraction = (quantity % 1000n).toString().padStart(3, '0');

            return `${whole}.${fraction}`;
        };

        // Start all stock balances at zero
        let physicalQty = 0n;
        let usableQty = 0n;

        // Calculate the stock balances using the updated item
        for (const batch of updatedItem.batches) {
            const batchQty = toMilliUnits(batch.remainingQty);

            // Add positive batch stock to physical stock
            physicalQty += batchQty;

            // Check whether the batch has arrived
            const hasArrived = getDateKey(batch.arrivalDate) <= today;

            // Check whether the batch has not expired
            const isNotExpired =
                batch.expiryDate === null
                    ? !updatedItem.expiryRequired
                    : getDateKey(batch.expiryDate) >= today;

            // Check whether the batch can be used
            const isUsable =
                batch.state === 'available' &&
                hasArrived &&
                isNotExpired;

            // Add usable stock
            if (isUsable) {
                usableQty += batchQty;
            }
        }

        // Calculate blocked stock
        const blockedQty = physicalQty - usableQty;

        // Calculate the low stock status
        const lowStock =
            updatedItem.isActive &&
            usableQty <= toMilliUnits(updatedItem.minStockAlert);

        // Return the updated item and its calculated stock balances
        return res.status(200).json({
            data: {
                id: updatedItem.id,
                supplierId: updatedItem.supplierId,
                name: updatedItem.name,
                category: updatedItem.category,
                unit: updatedItem.unit,
                minStockAlert: updatedItem.minStockAlert.toFixed(3),
                pricePerUnit: updatedItem.pricePerUnit
                    ? updatedItem.pricePerUnit.toFixed(2)
                    : null,
                leadTimeDays: updatedItem.leadTimeDays,
                expiryRequired: updatedItem.expiryRequired,
                isActive: updatedItem.isActive,
                supplier: updatedItem.supplier,
                physicalQty: formatQuantity(physicalQty),
                usableQty: formatQuantity(usableQty),
                blockedQty: formatQuantity(blockedQty),
                lowStock
            }
        });

    } catch (error) {
        // Pass unexpected errors to Express error handling
        next(error);
    }
};

// Handle GET /items/:id/batches
const getItemBatches = async (req, res, next) => {
    try {
        // Get the item ID from the URL parameter
        const { id } = req.params;

        // Get optional filters from the query parameters
        const { state, expiryStatus } = req.query;

        // Validate the item ID
        if (
            !/^[1-9]\d*$/.test(id) ||
            !Number.isSafeInteger(Number(id))
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Invalid item ID.'
                }
            });
        }

        // Convert the item ID into a number
        const itemId = Number(id);

        // Available batch states
        const validStates = [
            'available',
            'held'
        ];

        // Available expiry statuses
        const validExpiryStatuses = [
            'expired',
            'near_expiry',
            'normal',
            'not_applicable'
        ];

        // Validate the state filter
        if (
            state !== undefined &&
            (
                typeof state !== 'string' ||
                !validStates.includes(state)
            )
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Invalid batch state.'
                }
            });
        }

        // Validate the expiry status filter
        if (
            expiryStatus !== undefined &&
            (
                typeof expiryStatus !== 'string' ||
                !validExpiryStatuses.includes(expiryStatus)
            )
        ) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Invalid expiry status.'
                }
            });
        }

        // Find the item and check whether it exists
        const item = await prisma.item.findUnique({
            where: {
                id: itemId
            },
            select: {
                id: true,
                expiryRequired: true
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

        // Get today's date according to the Asia/Jakarta timezone
        const dateParts = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Jakarta',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
        }).formatToParts(new Date());

        const today =
            `${dateParts.find(part => part.type === 'year').value}-` +
            `${dateParts.find(part => part.type === 'month').value}-` +
            `${dateParts.find(part => part.type === 'day').value}`;

        // Convert a database date into YYYY-MM-DD format
        const getDateKey = (date) => {
            return date.toISOString().slice(0, 10);
        };

        // Get the current date as a UTC date key for date calculations
        const todayDate = new Date(`${today}T00:00:00.000Z`);

        // Get all batches belonging to this item
        const batches = await prisma.batch.findMany({
            where: {
                itemId,
                ...(state !== undefined ? { state } : {})
            },
            orderBy: {
                id: 'asc'
            }
        });

        // Calculate expiry information for every batch
        const calculatedBatches = batches.map(batch => {
            // Get the expiry date when available
            const expiryDateKey =
                batch.expiryDate === null
                    ? null
                    : getDateKey(batch.expiryDate);

            // Start with no expiry status
            let calculatedExpiryStatus;

            // Batches without an expiry date
            // are not applicable when expiry is not required
            if (expiryDateKey === null) {
                calculatedExpiryStatus = 'not_applicable';
            } else {
                // Convert expiry date into a UTC date
                const expiryDate = new Date(
                    `${expiryDateKey}T00:00:00.000Z`
                );

                // Calculate the difference in whole days
                const differenceInDays = Math.round(
                    (expiryDate.getTime() - todayDate.getTime()) /
                    (24 * 60 * 60 * 1000)
                );

                // An expiry date before today is expired
                if (differenceInDays < 0) {
                    calculatedExpiryStatus = 'expired';
                }
                // An expiry date from today through seven days ahead
                // is considered near expiry
                else if (differenceInDays <= 7) {
                    calculatedExpiryStatus = 'near_expiry';
                }
                // All other future expiry dates are normal
                else {
                    calculatedExpiryStatus = 'normal';
                }
            }

            // Determine whether this batch currently has usable stock
            const hasArrived =
                getDateKey(batch.arrivalDate) <= today;

            const isNotExpired =
                batch.expiryDate === null
                    ? !item.expiryRequired
                    : expiryDateKey >= today;

            const isUsable =
                batch.state === 'available' &&
                batch.remainingQty.greaterThan(0) &&
                hasArrived &&
                isNotExpired;

            // Return the batch with calculated information
            return {
                id: batch.id,
                itemId: batch.itemId,
                batchCode: batch.batchCode,
                initialQty: batch.initialQty.toFixed(3),
                remainingQty: batch.remainingQty.toFixed(3),
                arrivalDate: getDateKey(batch.arrivalDate),
                expiryDate: expiryDateKey,
                state: batch.state,
                expiryStatus: calculatedExpiryStatus,
                usableQty: isUsable
                    ? batch.remainingQty.toFixed(3)
                    : '0.000'
            };
        });

        // Apply the expiry status filter after calculating statuses
        const filteredBatches = expiryStatus === undefined
            ? calculatedBatches
            : calculatedBatches.filter(
                batch => batch.expiryStatus === expiryStatus
            );

        // Return the batches
        return res.status(200).json({
            data: filteredBatches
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
    createItem,
    updateItem,
    getItemBatches
};