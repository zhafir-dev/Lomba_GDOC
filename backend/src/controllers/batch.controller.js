
const prisma = require('../lib/prisma');

// Handle PATCH /batches/:id/state
const updateBatchState = async (req, res, next) => {
    try {
        // Get the batch ID from the URL
        const { id } = req.params;

        // Validate that the ID is a positive integer
        if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Invalid batch ID.'
                }
            });
        }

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

        // Only allow the "state" field
        const allowedFields = ['state'];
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

        // Get the new state
        const { state } = req.body;

        // Validate the requested state
        if (!['available', 'held'].includes(state)) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_INPUT',
                    message: 'Invalid batch state.'
                }
            });
        }

        // Find the batch and its item's expiry settings
        const batch = await prisma.batch.findUnique({
            where: {
                id: Number(id)
            },
            include: {
                item: {
                    select: {
                        expiryRequired: true
                    }
                }
            }
        });

        // Return 404 if the batch does not exist
        if (!batch) {
            return res.status(404).json({
                error: {
                    code: 'NOT_FOUND',
                    message: 'Batch not found.'
                }
            });
        }

        // Update only the batch state
        const updatedBatch = await prisma.batch.update({
            where: {
                id: Number(id)
            },
            data: {
                state
            },
            include: {
                item: {
                    select: {
                        expiryRequired: true
                    }
                }
            }
        });

        // Get today's date using the Asia/Jakarta timezone
        const today = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Jakarta',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
        }).format(new Date());

        // Convert the database date into YYYY-MM-DD format
        const arrivalDate = updatedBatch.arrivalDate
            .toISOString()
            .slice(0, 10);

        const expiryDate = updatedBatch.expiryDate
            ? updatedBatch.expiryDate.toISOString().slice(0, 10)
            : null;

        // Calculate expiry status
        let expiryStatus;

        if (!expiryDate) {
            expiryStatus = 'not_applicable';
        } else if (expiryDate < today) {
            expiryStatus = 'expired';
        } else {
            const todayDate = new Date(`${today}T00:00:00.000Z`);
            const expiry = new Date(`${expiryDate}T00:00:00.000Z`);

            const daysUntilExpiry = Math.round(
                (expiry - todayDate) / (1000 * 60 * 60 * 24)
            );

            expiryStatus = daysUntilExpiry <= 7
                ? 'near_expiry'
                : 'normal';
        }

        // Calculate whether the batch can currently be used
        const isUsable =
            updatedBatch.state === 'available' &&
            updatedBatch.remainingQty.greaterThan(0) &&
            arrivalDate <= today &&
            (
                expiryDate
                    ? expiryDate >= today
                    : !updatedBatch.item.expiryRequired
            );

        // Prepare the response without exposing internal item data
        const data = {
            id: updatedBatch.id,
            itemId: updatedBatch.itemId,
            batchCode: updatedBatch.batchCode,
            initialQty: updatedBatch.initialQty,
            remainingQty: updatedBatch.remainingQty,
            arrivalDate: updatedBatch.arrivalDate,
            expiryDate: updatedBatch.expiryDate,
            state: updatedBatch.state,
            expiryStatus,
            usableQty: isUsable
                ? updatedBatch.remainingQty
                : 0
        };

        // Return the updated batch
        return res.status(200).json({
            data
        });

    } catch (error) {
        // Pass unexpected errors to the error-handling middleware
        next(error);
    }
};

// Export the controller function
module.exports = {
    updateBatchState
};
