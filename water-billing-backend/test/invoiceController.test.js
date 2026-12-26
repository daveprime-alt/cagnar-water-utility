import assert from "node:assert/strict";
import test from "node:test";
import {
    createDeleteInvoiceHandler,
    createGetCustomerInvoicesHandler,
} from "../src/controllers/invoiceController.js";

function response() {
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

test("consumer invoices include usage from the related meter reading", async () => {
    let query;
    const handler = createGetCustomerInvoicesHandler({
        invoice: {
            async findMany(value) {
                query = value;
                return [
                    {
                        id: "invoice-1",
                        billingMonth: "2026-10",
                        status: "UNPAID",
                        closingReceivableCents: 4882,
                        reading: { unitsConsumed: 42 },
                        payments: [],
                    },
                ];
            },
        },
    });

    const res = response();

    await handler({ user: { id: "consumer-1" } }, res);

    assert.equal(res.statusCode, 200);
    assert.deepEqual(query.where, { reading: { customerId: "consumer-1" } });
    assert.deepEqual(query.include, {
        reading: { select: { unitsConsumed: true } },
        payments: { include: { reversal: true }, orderBy: { paidAt: "asc" } },
    });
    assert.deepEqual(res.body, [
        {
            id: "invoice-1",
            billingMonth: "2026-10",
            status: "UNPAID",
            closingReceivableCents: 4882,
            consumptionUnits: 42,
            amountPaidCents: 0,
            balanceCents: 4882,
        },
    ]);
});

test("admin can delete an unpaid invoice with no financial or later-reading dependencies", async () => {
    let deleteCalled = false;
    const invoice = {
        id: "invoice-1",
        status: "UNPAID",
        paymentCreditsCents: 0,
        reading: {
            id: "reading-1",
            customerId: "consumer-1",
            dateRead: new Date("2026-10-20T08:30:00.000Z"),
        },
        payments: [],
        mpesaTransactions: [],
        creditApplications: [],
        deficitApplications: [],
    };
    const tx = {
        async $queryRaw() {},
        invoice: {
            async findUnique() {
                return invoice;
            },
            async delete() {
                deleteCalled = true;
            },
        },
        paymentAllocation: {
            async findFirst() {
                return null;
            },
        },
        ledgerDeficit: {
            async findFirst() {
                return null;
            },
        },
        meterReading: {
            async findFirst() {
                return null;
            },
        },
    };
    const handler = createDeleteInvoiceHandler({
        async $transaction(work) {
            return work(tx);
        },
    });
    const res = response();

    await handler(
        { params: { id: "invoice-1" }, user: { role: "ADMIN" } },
        res,
    );

    assert.equal(res.statusCode, 200);
    assert.equal(deleteCalled, true);
    assert.deepEqual(res.body, { message: "Invoice deleted." });
});

test("invoice deletion preserves paid invoices", async () => {
    let deleteCalled = false;
    const invoice = {
        id: "invoice-1",
        status: "PAID",
        reading: { customerId: "consumer-1" },
    };
    const tx = {
        async $queryRaw() {},
        invoice: {
            async findUnique() {
                return invoice;
            },
            async delete() {
                deleteCalled = true;
            },
        },
    };
    const handler = createDeleteInvoiceHandler({
        async $transaction(work) {
            return work(tx);
        },
    });
    const res = response();

    await handler(
        { params: { id: "invoice-1" }, user: { role: "ADMIN" } },
        res,
    );

    assert.equal(res.statusCode, 409);
    assert.match(res.body.error, /only unpaid or held invoices/i);
    assert.equal(deleteCalled, false);
});

test("invoice deletion is blocked when a later reading depends on its balance", async () => {
    let deleteCalled = false;
    const invoice = {
        id: "invoice-1",
        status: "UNPAID",
        paymentCreditsCents: 0,
        reading: {
            id: "reading-1",
            customerId: "consumer-1",
            dateRead: new Date("2026-10-20T08:30:00.000Z"),
        },
        payments: [],
        mpesaTransactions: [],
        creditApplications: [],
        deficitApplications: [],
    };
    const tx = {
        async $queryRaw() {},
        invoice: {
            async findUnique() {
                return invoice;
            },
            async delete() {
                deleteCalled = true;
            },
        },
        paymentAllocation: {
            async findFirst() {
                return null;
            },
        },
        ledgerDeficit: {
            async findFirst() {
                return null;
            },
        },
        meterReading: {
            async findFirst() {
                return { id: "reading-2" };
            },
        },
    };
    const handler = createDeleteInvoiceHandler({
        async $transaction(work) {
            return work(tx);
        },
    });
    const res = response();

    await handler(
        { params: { id: "invoice-1" }, user: { role: "ADMIN" } },
        res,
    );

    assert.equal(res.statusCode, 409);
    assert.match(res.body.error, /later reading/i);
    assert.equal(deleteCalled, false);
});

test("meter readers cannot delete invoices", async () => {
    let transactionStarted = false;
    const handler = createDeleteInvoiceHandler({
        async $transaction() {
            transactionStarted = true;
        },
    });
    const res = response();

    await handler(
        { params: { id: "invoice-1" }, user: { role: "READER" } },
        res,
    );

    assert.equal(res.statusCode, 403);
    assert.equal(transactionStarted, false);
});

test("invoice deletion preserves unpaid invoices with payment history", async () => {
    let deleteCalled = false;
    const invoice = {
        id: "invoice-1",
        status: "UNPAID",
        paymentCreditsCents: 0,
        reading: {
            id: "reading-1",
            customerId: "consumer-1",
            dateRead: new Date("2026-10-20T08:30:00.000Z"),
        },
        payments: [{ id: "payment-1" }],
        mpesaTransactions: [],
        creditApplications: [],
        deficitApplications: [],
    };
    const tx = {
        async $queryRaw() {},
        invoice: {
            async findUnique() {
                return invoice;
            },
            async delete() {
                deleteCalled = true;
            },
        },
        paymentAllocation: {
            async findFirst() {
                return null;
            },
        },
        ledgerDeficit: {
            async findFirst() {
                return null;
            },
        },
        meterReading: {
            async findFirst() {
                return null;
            },
        },
    };
    const handler = createDeleteInvoiceHandler({
        async $transaction(work) {
            return work(tx);
        },
    });
    const res = response();

    await handler(
        { params: { id: "invoice-1" }, user: { role: "ADMIN" } },
        res,
    );

    assert.equal(res.statusCode, 409);
    assert.match(res.body.error, /payment or ledger history/i);
    assert.equal(deleteCalled, false);
});

test("invoice deletion preserves invoices with standalone payment allocations", async () => {
    let deleteCalled = false;
    const invoice = {
        id: "invoice-1",
        status: "UNPAID",
        paymentCreditsCents: 0,
        reading: {
            id: "reading-1",
            customerId: "consumer-1",
            dateRead: new Date("2026-10-20T08:30:00.000Z"),
        },
        payments: [],
        mpesaTransactions: [],
        creditApplications: [],
        deficitApplications: [],
    };
    const tx = {
        async $queryRaw() {},
        invoice: {
            async findUnique() {
                return invoice;
            },
            async delete() {
                deleteCalled = true;
            },
        },
        paymentAllocation: {
            async findFirst() {
                return { id: "allocation-1" };
            },
        },
        ledgerDeficit: {
            async findFirst() {
                return null;
            },
        },
        meterReading: {
            async findFirst() {
                return null;
            },
        },
    };
    const handler = createDeleteInvoiceHandler({
        async $transaction(work) {
            return work(tx);
        },
    });
    const res = response();

    await handler(
        { params: { id: "invoice-1" }, user: { role: "ADMIN" } },
        res,
    );

    assert.equal(res.statusCode, 409);
    assert.match(res.body.error, /payment or ledger history/i);
    assert.equal(deleteCalled, false);
});
