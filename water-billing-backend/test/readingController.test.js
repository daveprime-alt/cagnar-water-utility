import assert from "node:assert/strict";
import test from "node:test";
import {
    createDeleteReadingHandler,
    createGetAllReadingsHandler,
    createUpdateReadingHandler,
} from "../src/controllers/readingController.js";

function createResponse() {
    return {
        statusCode: null,
        body: null,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(body) {
            this.body = body;
            return this;
        },
    };
}

function createDeletePrisma(readings, { paymentAllocation = null, originatingDeficit = null } = {}) {
    const deletedReadingIds = [];
    return {
        deletedReadingIds,
        meterReading: {
            async findUnique() {
                return { customerId: "consumer-1" };
            },
        },
        async $transaction(work) {
            return work({
                async $queryRaw() {},
                meterReading: {
                    async findMany() {
                        return readings;
                    },
                    async delete({ where }) {
                        deletedReadingIds.push(where.id);
                    },
                },
                invoice: {
                    async findUnique({ where }) {
                        return readings.find((reading) => reading.invoice?.id === where.id)?.invoice ?? null;
                    },
                },
                paymentAllocation: {
                    async findFirst() {
                        return paymentAllocation;
                    },
                },
                ledgerDeficit: {
                    async findFirst() {
                        return originatingDeficit;
                    },
                },
            });
        },
    };
}

test("meter readers cannot delete readings", async () => {
    let databaseAccessed = false;
    const handler = createDeleteReadingHandler({
        meterReading: {
            async findUnique() {
                databaseAccessed = true;
            },
        },
    });
    const res = createResponse();

    await handler(
        { params: { id: "reading-1" }, user: { id: "reader-1", role: "READER" } },
        res,
    );

    assert.equal(res.statusCode, 403);
    assert.match(res.body.error, /administrators/i);
    assert.equal(databaseAccessed, false);
});

test("admin can delete a reading with an eligible unpaid invoice", async () => {
    const invoice = {
        id: "invoice-1",
        status: "UNPAID",
        paymentCreditsCents: 0,
        payments: [],
        mpesaTransactions: [],
        creditApplications: [],
        deficitApplications: [],
    };
    const prisma = createDeletePrisma([{
        id: "reading-1",
        customerId: "consumer-1",
        invoice,
    }]);
    const res = createResponse();

    await createDeleteReadingHandler(prisma)(
        { params: { id: "reading-1" }, user: { id: "admin-1", role: "ADMIN" } },
        res,
    );

    assert.equal(res.statusCode, 200);
    assert.match(res.body.message, /reading and its invoice deleted/i);
    assert.deepEqual(prisma.deletedReadingIds, ["reading-1"]);
});

test("admin cannot delete a reading with invoice payment history", async () => {
    const prisma = createDeletePrisma([{
        id: "reading-1",
        customerId: "consumer-1",
        invoice: {
            id: "invoice-1",
            status: "UNPAID",
            paymentCreditsCents: 0,
            payments: [{ id: "payment-1" }],
            mpesaTransactions: [],
            creditApplications: [],
            deficitApplications: [],
        },
    }]);
    const res = createResponse();

    await createDeleteReadingHandler(prisma)(
        { params: { id: "reading-1" }, user: { id: "admin-1", role: "ADMIN" } },
        res,
    );

    assert.equal(res.statusCode, 409);
    assert.match(res.body.error, /payment or ledger history/i);
    assert.deepEqual(prisma.deletedReadingIds, []);
});

test("admin cannot delete a reading while a later reading depends on it", async () => {
    const prisma = createDeletePrisma([
        { id: "reading-1", customerId: "consumer-1", invoice: null },
        { id: "reading-2", customerId: "consumer-1", invoice: null },
    ]);
    const res = createResponse();

    await createDeleteReadingHandler(prisma)(
        { params: { id: "reading-1" }, user: { id: "admin-1", role: "ADMIN" } },
        res,
    );

    assert.equal(res.statusCode, 409);
    assert.match(res.body.error, /later reading depends/i);
    assert.deepEqual(prisma.deletedReadingIds, []);
});

const NOW = new Date("2026-10-26T20:00:00.000Z");

function createPrisma(readings) {
    const calls = [];
    return {
        calls,
        meterReading: {
            async findMany(query) {
                calls.push(query);
                return readings;
            },
        },
    };
}

test("admin readings include billing, consumer, and reader display fields without phone numbers", async () => {
    const prisma = createPrisma([{
        id: "reading-1",
        previousReading: 100,
        currentReading: 145,
        unitsConsumed: 45,
        isRollover: false,
        dateRead: new Date("2026-10-20T08:30:00.000Z"),
        customerId: "consumer-1",
        readerId: "reader-1",
        customer: {
            id: "consumer-1",
            firstName: "Amina",
            middleName: "Wanjiku",
            lastName: "Njoroge",
            accountNumber: "WTR-001",
            phoneNumber: "254700000001",
            passwordHash: "must-not-be-included",
        },
        recordedBy: {
            id: "reader-1",
            firstName: "Peter",
            middleName: null,
            lastName: "Otieno",
            phoneNumber: "254700000002",
        },
        invoice: { billingMonth: "2026-10" },
    }]);
    const res = createResponse();

    await createGetAllReadingsHandler(prisma, () => NOW)(
        { user: { role: "ADMIN" } },
        res,
    );

    assert.equal(res.statusCode, 200);
    assert.deepEqual(prisma.calls[0].where, {});
    assert.deepEqual(res.body, [{
        id: "reading-1",
        previousReading: 100,
        currentReading: 145,
        consumptionUnits: 45,
        isRollover: false,
        billingMonth: "2026-10",
        createdAt: new Date("2026-10-20T08:30:00.000Z"),
        customer: {
            id: "consumer-1",
            name: "Amina Wanjiku Njoroge",
            accountNumber: "WTR-001",
        },
        recordedBy: {
            id: "reader-1",
            displayName: "Peter Otieno",
        },
    }]);
    assert.doesNotMatch(JSON.stringify(res.body), /phoneNumber|passwordHash|254700/);
});

test("reader readings remain restricted to the current billing month", async () => {
    const prisma = createPrisma([]);
    const res = createResponse();

    await createGetAllReadingsHandler(prisma, () => NOW)(
        { user: { role: "READER" } },
        res,
    );

    assert.equal(res.statusCode, 200);
    assert.deepEqual(prisma.calls[0].where, {
        dateRead: {
            gte: new Date("2026-10-01T00:00:00.000Z"),
            lt: new Date("2026-11-01T00:00:00.000Z"),
        },
    });
});

test("missing legacy reading and reader attribution data returns nullable fields", async () => {
    const prisma = createPrisma([{
        id: "legacy-reading",
        previousReading: null,
        currentReading: 145,
        unitsConsumed: null,
        isRollover: false,
        dateRead: new Date("2020-01-10T08:30:00.000Z"),
        customerId: "legacy-consumer",
        readerId: null,
        customer: {
            id: "legacy-consumer",
            firstName: "Amina",
            middleName: null,
            lastName: "Njoroge",
            accountNumber: null,
        },
        recordedBy: null,
        invoice: null,
    }]);
    const res = createResponse();

    await createGetAllReadingsHandler(prisma, () => NOW)(
        { user: { role: "ADMIN" } },
        res,
    );

    assert.equal(res.statusCode, 200);
    assert.equal(res.body[0].previousReading, null);
    assert.equal(res.body[0].consumptionUnits, null);
    assert.equal(res.body[0].billingMonth, null);
    assert.deepEqual(res.body[0].recordedBy, { id: null, displayName: null });
});

test("readers cannot correct a reading from a previous billing month", async () => {
    const oldReading = {
        id: "reading-1",
        customerId: "consumer-1",
        readerId: "reader-1",
        dateRead: new Date("2026-09-30T23:59:59.999Z"),
        previousReading: 100,
        currentReading: 145,
        unitsConsumed: 45,
        isRollover: false,
        invoice: null,
    };
    let updateCalled = false;
    const prisma = {
        meterReading: {
            async findUnique() {
                return { customerId: oldReading.customerId };
            },
        },
        async $transaction(work) {
            return work({
                async $queryRaw() {},
                meterReading: {
                    async findMany() {
                        return [oldReading];
                    },
                    async update() {
                        updateCalled = true;
                        return oldReading;
                    },
                },
            });
        },
    };
    const res = createResponse();

    await createUpdateReadingHandler(prisma, () => NOW)(
        {
            params: { id: oldReading.id },
            body: { currentReading: 150 },
            user: { id: "reader-1", role: "READER" },
        },
        res,
    );

    assert.equal(res.statusCode, 403);
    assert.match(res.body.error, /current billing month/i);
    assert.equal(updateCalled, false);
});

test("admin correction preserves an existing payment credit", async () => {
    const invoice = {
        id: "invoice-1",
        currentBillCents: 348000,
        openingReceivableCents: 0,
        paymentCreditsCents: 4000,
        kplcAdjustmentCents: 0,
        closingReceivableCents: 344000,
        unitRateCents: 11600,
        status: "UNPAID",
        billingMonth: "2026-10",
    };
    const reading = {
        id: "reading-1",
        customerId: "consumer-1",
        readerId: "reader-1",
        dateRead: new Date("2026-10-26T08:30:00.000Z"),
        previousReading: 100,
        currentReading: 145,
        unitsConsumed: 45,
        isRollover: false,
        invoice,
    };
    let invoiceUpdate;
    const prisma = {
        meterReading: {
            async findUnique() {
                return { customerId: "consumer-1" };
            },
        },
        async $transaction(work) {
            return work({
                async $queryRaw() {},
                meterReading: {
                    async findMany() {
                        return [reading];
                    },
                    async update({ data }) {
                        Object.assign(reading, data);
                        return structuredClone(reading);
                    },
                },
                invoice: {
                    async update({ data }) {
                        invoiceUpdate = data;
                        Object.assign(invoice, data);
                        return invoice;
                    },
                },
                user: {
                    async findUnique() {
                        return { firstName: "Amina", phoneNumber: null };
                    },
                },
            });
        },
    };
    const res = createResponse();
    await createUpdateReadingHandler(prisma, () => NOW)(
        {
            params: { id: reading.id },
            body: { currentReading: 150 },
            user: { id: "admin-1", role: "ADMIN" },
        },
        res,
    );
    assert.equal(res.statusCode, 200);
    assert.equal(invoiceUpdate.paymentCreditsCents, 4000);
    assert.equal(invoiceUpdate.closingReceivableCents, 150 * 11600 - 4000);
});

test("readers can correct their own reading from the current billing month", async () => {
    const currentReading = {
        id: "reading-2",
        customerId: "consumer-1",
        readerId: "reader-1",
        dateRead: new Date("2026-10-26T08:30:00.000Z"),
        previousReading: 100,
        currentReading: 145,
        unitsConsumed: 45,
        isRollover: false,
        invoice: null,
    };
    let updateData;
    const prisma = {
        meterReading: {
            async findUnique() {
                return { customerId: currentReading.customerId };
            },
        },
        async $transaction(work) {
            return work({
                async $queryRaw() {},
                meterReading: {
                    async findMany() {
                        return [currentReading];
                    },
                    async update({ data }) {
                        updateData = data;
                        return { ...currentReading, ...data };
                    },
                },
                user: {
                    async findUnique() {
                        return { firstName: "Amina", phoneNumber: null };
                    },
                },
            });
        },
    };
    const res = createResponse();

    await createUpdateReadingHandler(prisma, () => NOW)(
        {
            params: { id: currentReading.id },
            body: { currentReading: 150 },
            user: { id: "reader-1", role: "READER" },
        },
        res,
    );

    assert.equal(res.statusCode, 200);
    assert.equal(updateData.currentReading, 150);
});
