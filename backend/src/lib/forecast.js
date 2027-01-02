const crypto = require('node:crypto');
const prisma = require('./prisma');

const NEAR_EXPIRY_DAYS = 7;

const toDateString = (date) => date.toISOString().slice(0, 10);

const getOperationalDate = () => {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Jakarta',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).formatToParts(new Date());
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return `${values.year}-${values.month}-${values.day}`;
};

const diffDays = (from, to) => Math.floor(
    (new Date(`${to}T00:00:00.000Z`).getTime() -
        new Date(`${from}T00:00:00.000Z`).getTime()) / 86400000
);

const canonicalStringify = (value) => {
    if (Array.isArray(value)) {
        return `[${value.map(canonicalStringify).join(',')}]`;
    }
    if (value && typeof value === 'object') {
        return `{${Object.keys(value).sort()
            .map(key => `${JSON.stringify(key)}:${canonicalStringify(value[key])}`)
            .join(',')}}`;
    }
    return JSON.stringify(value);
};

const fingerprint = (value) => crypto
    .createHash('sha256')
    .update(canonicalStringify(value))
    .digest('hex');

const buildItemForecast = async (itemId, coverageDays = 3) => {
    const today = getOperationalDate();
    const item = await prisma.item.findUnique({
        where: { id: itemId },
        include: { supplier: true }
    });

    if (!item) return null;
    if (!item.isActive) {
        throw Object.assign(new Error('Item is inactive.'), {
            statusCode: 422,
            code: 'INVALID_STATE'
        });
    }

    const [batches, flocks, feedRules] = await Promise.all([
        prisma.batch.findMany({
            where: {
                itemId,
                remainingQty: { gt: 0 }
            },
            orderBy: [{ expiryDate: 'asc' }, { arrivalDate: 'asc' }, { id: 'asc' }]
        }),
        prisma.flock.findMany({
            where: { isActive: true, population: { gt: 0 } }
        }),
        prisma.feedRule.findMany({
            where: { itemId },
            include: { item: true }
        })
    ]);

    const eligibleBatches = batches
        .filter(batch => batch.state === 'available')
        .filter(batch => toDateString(batch.arrivalDate) <= today)
        .filter(batch => batch.expiryDate
            ? diffDays(today, toDateString(batch.expiryDate)) >= 0
            : !item.expiryRequired)
        .sort((a, b) =>
            (a.expiryDate?.getTime() ?? Infinity) -
            (b.expiryDate?.getTime() ?? Infinity));

    const batchEvidence = eligibleBatches.map(batch => ({
        batchId: batch.id,
        batchCode: batch.batchCode,
        remainingQty: batch.remainingQty.toFixed(3),
        arrivalDate: toDateString(batch.arrivalDate),
        expiryDate: batch.expiryDate ? toDateString(batch.expiryDate) : null,
        state: batch.state
    }));

    const usableQty = eligibleBatches.reduce(
        (sum, batch) => sum + Number(batch.remainingQty),
        0
    );

    const horizon = [];
    const demandByDay = [];
    const missingData = [];
    let dailyDemand = 0;
    const usableByDay = [];

    for (let offset = 0; offset < (item.leadTimeDays ?? 0) + coverageDays; offset += 1) {
        const date = new Date(`${today}T00:00:00.000Z`);
        date.setUTCDate(date.getUTCDate() + offset);
        const dateString = toDateString(date);
        let demand = 0;

        for (const flock of flocks) {
            const ageDays = Math.max(0, diffDays(toDateString(flock.hatchDate), dateString));
            const rule = feedRules.find(candidate =>
                candidate.flockId === flock.id &&
                ageDays >= candidate.ageFromDays &&
                ageDays <= candidate.ageToDays);

            if (rule) {
                demand += Number(flock.population) * Number(rule.kgPerBirdDay);
            } else if (item.category === 'feed' &&
                item.unit.trim().toLowerCase() === 'kg') {
                missingData.push(`No feed rule for flock ${flock.id} on ${dateString}.`);
            }
        }

        demandByDay.push({ date: dateString, demandQty: Number(demand.toFixed(3)) });
        horizon.push(demand);
        dailyDemand += demand;
    }

    let remainingStock = usableQty;
    const projectedDemand = demandByDay.map((day, index) => {
        const before = remainingStock;
        const after = Math.max(0, before - day.demandQty);
        remainingStock = after;
        return {
            ...day,
            openingStock: Number(before.toFixed(3)),
            closingStock: Number(after.toFixed(3)),
            projectedShortfall: Number(Math.max(0, day.demandQty - before).toFixed(3)),
            dayIndex: index
        };
    });
    usableByDay.push(...projectedDemand);

    const leadTimeDays = item.leadTimeDays ?? 0;
    const demandBeforeArrival = horizon
        .slice(0, leadTimeDays)
        .reduce((sum, value) => sum + value, 0);
    const demandAfterArrival = horizon
        .slice(leadTimeDays)
        .reduce((sum, value) => sum + value, 0);
    const shortfallBeforeArrival = Math.max(0, demandBeforeArrival - usableQty);
    const shortfallAfterArrival = Math.max(
        0,
        demandBeforeArrival + demandAfterArrival -
        usableQty -
        shortfallBeforeArrival
    );

    let shortfallQty = shortfallAfterArrival;
    if (shortfallBeforeArrival > 0) {
        shortfallQty = 0;
    }

    const nearExpiry = eligibleBatches
        .filter(batch => batch.expiryDate &&
            diffDays(today, toDateString(batch.expiryDate)) <= NEAR_EXPIRY_DAYS)
        .map(batch => ({
            batchId: batch.id,
            batchCode: batch.batchCode,
            expiryDate: toDateString(batch.expiryDate),
            daysRemaining: diffDays(today, toDateString(batch.expiryDate))
        }));

    const risks = [];
    if (usableQty <= Number(item.minStockAlert)) risks.push('LOW_STOCK');
    if (nearExpiry.length > 0) risks.push('NEAR_EXPIRY');

    const missingSupplier = !item.supplier ||
        !item.supplier.isActive ||
        item.pricePerUnit === null ||
        item.leadTimeDays === null;
    if (missingSupplier) missingData.push('Active supplier, price, and lead time are required.');

    const outcome = shortfallBeforeArrival > 0
        ? 'needs_confirmation'
        : missingData.length > 0
            ? 'needs_confirmation'
            : shortfallQty > 0
                ? 'recommend_purchase'
                : 'no_reorder';

    const snapshot = {
        version: 1,
        itemId,
        asOfDate: today,
        coverageDays,
        item: {
            id: item.id,
            name: item.name,
            category: item.category,
            unit: item.unit,
            minStockAlert: item.minStockAlert.toFixed(3),
            pricePerUnit: item.pricePerUnit?.toFixed(2) ?? null,
            leadTimeDays: item.leadTimeDays,
            expiryRequired: item.expiryRequired,
            supplier: item.supplier
                ? {
                    id: item.supplier.id,
                    name: item.supplier.name,
                    pricePerUnit: item.pricePerUnit?.toFixed(2) ?? null,
                    unit: item.unit,
                    leadTimeDays: item.leadTimeDays,
                    isActive: item.supplier.isActive
                }
                : null
        },
        usableQty: Number(usableQty.toFixed(3)),
        batches: batchEvidence,
        flocks: flocks.map(flock => ({
            id: flock.id,
            population: flock.population,
            hatchDate: toDateString(flock.hatchDate),
            isActive: flock.isActive
        })),
        feedRules: feedRules.map(rule => ({
            id: rule.id,
            flockId: rule.flockId,
            itemId: rule.itemId,
            ageFromDays: rule.ageFromDays,
            ageToDays: rule.ageToDays,
            kgPerBirdDay: rule.kgPerBirdDay.toFixed(5),
            sourceNote: rule.sourceNote
        })),
        demandByDay,
        usableByDay,
        demandBeforeArrival: Number(demandBeforeArrival.toFixed(3)),
        demandAfterArrival: Number(demandAfterArrival.toFixed(3)),
        shortfallBeforeArrival: Number(shortfallBeforeArrival.toFixed(3)),
        shortfallAfterArrival: Number(shortfallAfterArrival.toFixed(3)),
        suggestedQty: Number(shortfallQty.toFixed(3)),
        firstShortfallDate: demandByDay.find(day =>
            day.demandQty > 0 &&
            day.date >= today
        )?.date ?? null,
        nearExpiry,
        risks,
        missingData: [...new Set(missingData)]
    };

    return {
        outcome,
        dailyDemand: dailyDemand / Math.max(1, leadTimeDays + coverageDays),
        snapshot,
        fingerprint: fingerprint(snapshot)
    };
};

module.exports = {
    buildItemForecast,
    fingerprint,
    getOperationalDate
};
