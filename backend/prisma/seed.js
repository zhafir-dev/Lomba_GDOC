require('dotenv/config');

const bcrypt = require('bcryptjs');
const { PrismaPg } = require('@prisma/adapter-pg');
const { PrismaClient } = require('../generated/prisma');

const databaseUrl = process.env.DATABASE_URL;
const ownerPassword = process.env.DEMO_OWNER_PASSWORD;
const staffPassword = process.env.DEMO_OPERATOR_PASSWORD;

if (!databaseUrl) {
    throw new Error('DATABASE_URL is required.');
}

if (
    !ownerPassword ||
    !staffPassword ||
    ownerPassword === staffPassword ||
    ownerPassword.length < 12 ||
    staffPassword.length < 12
) {
    throw new Error(
        'Set DEMO_OWNER_PASSWORD and DEMO_OPERATOR_PASSWORD to different passwords of at least 12 characters.'
    );
}

const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: databaseUrl })
});

const addUtcDays = (days) => {
    const date = new Date();
    date.setUTCHours(0, 0, 0, 0);
    date.setUTCDate(date.getUTCDate() + days);
    return date;
};

const findOrCreateByName = async (modelName, data) => {
    const existing = await prisma[modelName].findFirst({
        where: { name: data.name }
    });

    if (existing) {
        return prisma[modelName].update({
            where: { id: existing.id },
            data
        });
    }

    return prisma[modelName].create({ data });
};

const findOrCreateBatch = async (itemId, batchCode, data) => {
    const existing = await prisma.batch.findFirst({
        where: { itemId, batchCode }
    });

    if (existing) {
        return existing;
    }

    return prisma.batch.create({
        data: { itemId, batchCode, ...data }
    });
};

const ensureMovement = async ({
    batchId,
    userId,
    flockId,
    type,
    quantity,
    requestKey
}) => {
    const existing = await prisma.stockMovement.findFirst({
        where: { batchId, requestKey }
    });

    if (existing) {
        return existing;
    }

    return prisma.stockMovement.create({
        data: {
            batchId,
            userId,
            flockId,
            type,
            quantity,
            requestKey
        }
    });
};

async function main() {
    const [ownerPasswordHash, staffPasswordHash] = await Promise.all([
        bcrypt.hash(ownerPassword, 10),
        bcrypt.hash(staffPassword, 10)
    ]);

    const owner = await prisma.user.upsert({
        where: { email: 'owner@example.invalid' },
        update: {
            name: 'Demo Owner',
            passwordHash: ownerPasswordHash,
            role: 'owner',
            isActive: true
        },
        create: {
            name: 'Demo Owner',
            email: 'owner@example.invalid',
            passwordHash: ownerPasswordHash,
            role: 'owner',
            isActive: true
        }
    });

    const staff = await prisma.user.upsert({
        where: { email: 'staff@example.invalid' },
        update: {
            name: 'Demo Staff',
            passwordHash: staffPasswordHash,
            role: 'staff',
            isActive: true
        },
        create: {
            name: 'Demo Staff',
            email: 'staff@example.invalid',
            passwordHash: staffPasswordHash,
            role: 'staff',
            isActive: true
        }
    });

    const broilerFlock = await findOrCreateByName('flock', {
        name: 'Demo Broiler Kandang A',
        breedType: 'broiler',
        population: 2000,
        hatchDate: addUtcDays(-20),
        isActive: true
    });

    const layerFlock = await findOrCreateByName('flock', {
        name: 'Demo Layer Kandang B',
        breedType: 'layer',
        population: 3000,
        hatchDate: addUtcDays(-180),
        isActive: true
    });

    const lowStockItem = await findOrCreateByName('item', {
        name: 'Demo Pakan Starter',
        category: 'feed',
        unit: 'kg',
        minStockAlert: 100,
        pricePerUnit: 8000,
        leadTimeDays: 2,
        expiryRequired: true,
        isActive: true
    });

    const nearExpiryItem = await findOrCreateByName('item', {
        name: 'Demo Vitamin Cepat Kedaluwarsa',
        category: 'vitamin',
        unit: 'pcs',
        minStockAlert: 10,
        pricePerUnit: 5000,
        leadTimeDays: 3,
        expiryRequired: true,
        isActive: true
    });

    const lowStockBatch = await findOrCreateBatch(
        lowStockItem.id,
        'DEMO-LOW-STOCK',
        {
            arrivalDate: addUtcDays(-3),
            expiryDate: addUtcDays(30)
        }
    );

    const nearExpiryBatch = await findOrCreateBatch(
        nearExpiryItem.id,
        'DEMO-NEAR-EXPIRY',
        {
            arrivalDate: addUtcDays(-10),
            expiryDate: addUtcDays(5)
        }
    );

    await ensureMovement({
        batchId: lowStockBatch.id,
        userId: owner.id,
        type: 'in',
        quantity: 25,
        requestKey: 'demo-low-stock-in'
    });

    await ensureMovement({
        batchId: nearExpiryBatch.id,
        userId: owner.id,
        type: 'in',
        quantity: 50,
        requestKey: 'demo-near-expiry-in'
    });

    await ensureMovement({
        batchId: nearExpiryBatch.id,
        flockId: broilerFlock.id,
        userId: staff.id,
        type: 'out',
        quantity: 8,
        requestKey: 'demo-near-expiry-out'
    });

    await ensureMovement({
        batchId: lowStockBatch.id,
        flockId: layerFlock.id,
        userId: staff.id,
        type: 'out',
        quantity: 5,
        requestKey: 'demo-low-stock-out'
    });

    console.log('Demo seed is complete and idempotent.');
    console.log('Owner: owner@example.invalid');
    console.log('Staff: staff@example.invalid');
}

main()
    .catch((error) => {
        console.error(error);
        process.exitCode = 1;
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
