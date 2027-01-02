import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { PrismaPg } from '@prisma/adapter-pg';

const require = createRequire(import.meta.url);
const { PrismaClient } = require('../generated/prisma');

const databaseUrl = new URL(process.env.DATABASE_URL);
assert.equal(databaseUrl.pathname, '/farmstock_mvp9_test');

const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: databaseUrl.toString() })
});

test('parallel identical movement request key remains idempotent', async () => {
    const key = randomUUID();
    const owner = await prisma.user.create({
        data: {
            name: 'Concurrent Owner',
            email: `concurrent-${randomUUID()}@example.invalid`,
            passwordHash: 'test-only',
            role: 'owner'
        }
    });
    const item = await prisma.item.create({
        data: {
            name: `Concurrent Item ${key}`,
            category: 'equipment',
            unit: 'pcs'
        }
    });
    const batch = await prisma.batch.create({
        data: {
            itemId: item.id,
            batchCode: `CONCURRENT-${key}`,
            arrivalDate: new Date()
        }
    });

    const results = await Promise.allSettled([
        prisma.stockMovement.create({
            data: {
                batchId: batch.id,
                userId: owner.id,
                type: 'in',
                quantity: '20.000',
                requestKey: key
            }
        }),
        prisma.stockMovement.create({
            data: {
                batchId: batch.id,
                userId: owner.id,
                type: 'in',
                quantity: '20.000',
                requestKey: key
            }
        })
    ]);
    assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
    assert.equal(results.filter(result => result.status === 'rejected').length, 1);

    const movementCount = await prisma.stockMovement.count({
        where: { requestKey: key }
    });
    assert.equal(movementCount, 1);

    await prisma.$executeRawUnsafe(
        'DROP TRIGGER IF EXISTS movement_immutable ON stock_movements'
    );
    await prisma.$executeRawUnsafe(
        'DELETE FROM stock_movements WHERE request_key = $1',
        key
    );
    await prisma.$executeRawUnsafe(`
        CREATE TRIGGER movement_immutable
        BEFORE UPDATE OR DELETE ON stock_movements
        FOR EACH ROW EXECUTE FUNCTION reject_movement_edit()
    `);
    await prisma.batch.delete({ where: { id: batch.id } });
    await prisma.item.delete({ where: { id: item.id } });
    await prisma.user.delete({ where: { id: owner.id } });
});
