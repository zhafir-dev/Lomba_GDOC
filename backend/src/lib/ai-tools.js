const prisma = require('./prisma');

const toolDefinitions = {
    getInventory: {
        description: 'Read inventory quantities for one item.',
        parameters: {
            type: 'object',
            properties: { itemId: { type: 'integer', minimum: 1 } },
            required: ['itemId']
        }
    },
    checkExpiringBatches: {
        description: 'Read expiring, held, and expired batch evidence for one item.',
        parameters: {
            type: 'object',
            properties: { itemId: { type: 'integer', minimum: 1 } },
            required: ['itemId']
        }
    },
    getFlockData: {
        description: 'Read active flock, age, population, and feed-rule coverage for one item.',
        parameters: {
            type: 'object',
            properties: { itemId: { type: 'integer', minimum: 1 } },
            required: ['itemId']
        }
    },
    getFeedForecast: {
        description: 'Read deterministic feed forecast evidence for one item.',
        parameters: {
            type: 'object',
            properties: {
                itemId: { type: 'integer', minimum: 1 },
                coverageDays: { type: 'integer', minimum: 1, maximum: 14 }
            },
            required: ['itemId', 'coverageDays']
        }
    },
    getSupplierInfo: {
        description: 'Read the active supplier snapshot for one item.',
        parameters: {
            type: 'object',
            properties: { itemId: { type: 'integer', minimum: 1 } },
            required: ['itemId']
        }
    }
};

const assertToolArgs = (args, runItemId) => {
    if (!args || !Number.isSafeInteger(args.itemId) || args.itemId <= 0) {
        throw new Error('Invalid tool itemId.');
    }
    if (args.itemId !== runItemId) {
        throw new Error('Tool itemId does not match the analysis run.');
    }
};

const getInventory = async (args, runItemId) => {
    assertToolArgs(args, runItemId);
    const item = await prisma.item.findUnique({
        where: { id: args.itemId },
        select: { id: true, unit: true, isActive: true }
    });
    if (!item) throw new Error('Item not found.');

    const batches = await prisma.batch.findMany({
        where: { itemId: args.itemId, remainingQty: { gt: 0 } },
        select: {
            id: true,
            batchCode: true,
            remainingQty: true,
            arrivalDate: true,
            expiryDate: true,
            state: true
        }
    });

    const physicalQty = batches.reduce((sum, batch) => sum + Number(batch.remainingQty), 0);
    return {
        itemId: item.id,
        unit: item.unit,
        isActive: item.isActive,
        physicalQty: Number(physicalQty.toFixed(3)),
        batchCount: batches.length
    };
};

const checkExpiringBatches = async (args, runItemId) => {
    assertToolArgs(args, runItemId);
    const today = new Date();
    const batches = await prisma.batch.findMany({
        where: { itemId: args.itemId, remainingQty: { gt: 0 } },
        select: {
            id: true,
            batchCode: true,
            remainingQty: true,
            expiryDate: true,
            state: true
        }
    });

    return batches.map(batch => ({
        batchId: batch.id,
        batchCode: batch.batchCode,
        remainingQty: batch.remainingQty.toFixed(3),
        expiryDate: batch.expiryDate ? batch.expiryDate.toISOString().slice(0, 10) : null,
        state: batch.state,
        expired: batch.expiryDate ? batch.expiryDate < today : false
    }));
};

const getFlockData = async (args, runItemId) => {
    assertToolArgs(args, runItemId);
    const rules = await prisma.feedRule.findMany({
        where: { itemId: args.itemId },
        include: {
            flock: {
                select: { id: true, breedType: true, population: true, hatchDate: true, isActive: true }
            }
        }
    });

    return rules.map(rule => ({
        flockId: rule.flockId,
        breedType: rule.flock.breedType,
        population: rule.flock.population,
        ageFromDays: rule.ageFromDays,
        ageToDays: rule.ageToDays,
        kgPerBirdDay: rule.kgPerBirdDay.toFixed(5),
        sourceNote: rule.sourceNote,
        isActive: rule.flock.isActive
    }));
};

const getFeedForecast = async (args, runItemId, forecast) => {
    assertToolArgs(args, runItemId);
    if (args.coverageDays !== forecast.snapshot.coverageDays) {
        throw new Error('Coverage days do not match the analysis run.');
    }
    return forecast.snapshot;
};

const getSupplierInfo = async (args, runItemId) => {
    assertToolArgs(args, runItemId);
    const item = await prisma.item.findUnique({
        where: { id: args.itemId },
        include: {
            supplier: {
                select: { id: true, name: true, address: true, isActive: true }
            }
        }
    });
    if (!item) throw new Error('Item not found.');

    return {
        itemId: item.id,
        supplier: item.supplier
            ? {
                id: item.supplier.id,
                name: item.supplier.name,
                isActive: item.supplier.isActive
            }
            : null,
        pricePerUnit: item.pricePerUnit?.toFixed(2) ?? null,
        leadTimeDays: item.leadTimeDays,
        unit: item.unit
    };
};

const toolHandlers = {
    getInventory,
    checkExpiringBatches,
    getFlockData,
    getFeedForecast,
    getSupplierInfo
};

const executeTool = async (name, args, runItemId, forecast) => {
    const handler = toolHandlers[name];
    if (!handler) throw new Error('Tool is not allowlisted.');
    return handler(args, runItemId, forecast);
};

module.exports = {
    toolDefinitions,
    executeTool
};
