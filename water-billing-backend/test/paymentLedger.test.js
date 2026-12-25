import assert from "node:assert/strict";
import test from "node:test";
import {
    createRecordManualPaymentHandler,
} from "../src/controllers/paymentController.js";
import { createReversePaymentHandler } from "../src/controllers/paymentReversalController.js";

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

function createPaymentPrisma({ invoiceStatus = "UNPAID", closingCents = 10000, payments = [] } = {}) {
    const state = {
        invoiceStatus,
        closingCents,
        paymentCreditsCents: 0,
        payments,
        reversalCount: 0,
        creditCents: 0,
    };
    const invoice = {
        id: "invoice-1",
        customerId: "consumer-1",
        currentBillCents: 10000,
        openingReceivableCents: 0,
        kplcAdjustmentCents: 0,
        paymentCreditsCents: 0,
        closingReceivableCents: closingCents,
        unitRateCents: 11600,
        status: invoiceStatus,
        reading: {
            customerId: "consumer-1",
            customer: { phoneNumber: "254712345678" },
        },
    };
    const tx = {
        $queryRaw: async () => {},
        invoice: {
            async findUnique() {
                return structuredClone(invoice);
            },
            async findFirst() {
                return structuredClone(invoice);
            },
            async update({ data }) {
                Object.assign(invoice, data);
                state.invoiceStatus = invoice.status;
                state.closingCents = invoice.closingReceivableCents;
                state.paymentCreditsCents = invoice.paymentCreditsCents;
                return structuredClone(invoice);
            },
            async updateMany({ data }) {
                Object.assign(invoice, data);
                return { count: 1 };
            },
        },
        payment: {
            async findUnique({ where }) {
                if (where.idempotencyKey) {
                    return state.payments.find((payment) => payment.idempotencyKey === where.idempotencyKey) ?? null;
                }
                if (where.activeReceiptCode) {
                    return state.payments.find((payment) => payment.activeReceiptCode === where.activeReceiptCode) ?? null;
                }
                if (where.id) {
                    return state.payments.find((payment) => payment.id === where.id) ?? null;
                }
                return null;
            },
            async create({ data }) {
                const payment = { id: `payment-${state.payments.length + 1}`, ...data, reversal: null };
                state.payments.push(payment);
                return payment;
            },
            async update() {
                return {};
            },
        },
        paymentAllocation: {
            async create() {
                return {};
            },
        },
        paymentReversal: {
            async create({ data }) {
                return { id: "reversal-1", ...data };
            },
        },
        customerAccountLedger: {
            async upsert({ where, update, create }) {
                if (update.creditCents.increment) state.creditCents += update.creditCents.increment;
                if (update.creditCents.decrement) state.creditCents -= update.creditCents.decrement;
                return where.customerId ? create : {};
            },
        },
        ledgerDeficit: {
            async create({ data }) {
                return { id: "deficit-1", ...data };
            },
        },
        ledgerDeficitApplication: {
            async create() {
                return {};
            },
        },
        creditApplication: {
            async deleteMany() {},
        },
        mPesaTransaction: {},
    };
    const prisma = {
        state,
        async $transaction(work) {
            return work(tx);
        },
        async invoice() {},
        sMSQueue: {
            async updateMany() {
                return { count: 1 };
            },
        },
    };
    return { prisma, invoice };
}

test("manual payment API rejects non-admin callers", async () => {
    const { prisma } = createPaymentPrisma();
    const res = response();
    await createRecordManualPaymentHandler(prisma)(
        {
            params: { id: "invoice-1" },
            user: { id: "reader-1", role: "READER" },
            body: { amountCents: 1000, method: "CASH", idempotencyKey: "key-1" },
        },
        res,
    );
    assert.equal(res.statusCode, 403);
});

test("manual full, partial and overpayments update balance and credit once", async () => {
    const full = createPaymentPrisma();
    await createRecordManualPaymentHandler(full.prisma)(
        {
            params: { id: "invoice-1" },
            user: { id: "admin-1", role: "ADMIN" },
            body: { amountCents: 10000, method: "CASH", idempotencyKey: "full-key" },
        },
        response(),
    );
    assert.equal(full.prisma.state.invoiceStatus, "PAID");
    assert.equal(full.prisma.state.closingCents, 0);

    const part = createPaymentPrisma();
    await createRecordManualPaymentHandler(part.prisma)(
        {
            params: { id: "invoice-1" },
            user: { id: "admin-1", role: "ADMIN" },
            body: { amountCents: 4000, method: "BANK", idempotencyKey: "part-key" },
        },
        response(),
    );
    assert.equal(part.prisma.state.invoiceStatus, "UNPAID");
    assert.equal(part.prisma.state.closingCents, 6000);

    const over = createPaymentPrisma();
    await createRecordManualPaymentHandler(over.prisma)(
        {
            params: { id: "invoice-1" },
            user: { id: "admin-1", role: "ADMIN" },
            body: { amountCents: 12500, method: "CASH", idempotencyKey: "over-key" },
        },
        response(),
    );
    assert.equal(over.prisma.state.invoiceStatus, "PAID");
    assert.equal(over.prisma.state.closingCents, -2500);
    assert.equal(over.prisma.state.creditCents, 2500);
});

test("idempotent manual submission returns the existing payment", async () => {
    const existing = { id: "payment-existing", idempotencyKey: "same-key", idempotencyPayloadHash: null };
    const { prisma } = createPaymentPrisma({ payments: [existing] });
    const res = response();
    await createRecordManualPaymentHandler(prisma)(
        {
            params: { id: "invoice-1" },
            user: { id: "admin-1", role: "ADMIN" },
            body: { amountCents: 1000, method: "CASH", idempotencyKey: "same-key" },
        },
        res,
    );
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.duplicate, true);
});

test("a payment cannot be reversed twice", async () => {
    const { prisma } = createPaymentPrisma({
        payments: [{
            id: "payment-1",
            invoiceId: "invoice-1",
            reversal: { id: "reversal-existing" },
        }],
    });
    const res = response();
    await createReversePaymentHandler(prisma)(
        {
            params: { paymentId: "payment-1" },
            user: { id: "admin-1", role: "ADMIN" },
            body: { reason: "Wrong entry" },
        },
        res,
    );
    assert.equal(res.statusCode, 409);
});

test("held, paid and pending latest invoices block manual entry", async () => {
    for (const status of ["ADMIN_HOLD", "PAID", "PENDING_PAYMENT"]) {
        const { prisma } = createPaymentPrisma({ invoiceStatus: status });
        const res = response();
        await createRecordManualPaymentHandler(prisma)(
            {
                params: { id: "invoice-1" },
                user: { id: "admin-1", role: "ADMIN" },
                body: { amountCents: 1000, method: "CASH", idempotencyKey: `key-${status}` },
            },
            res,
        );
        assert.equal(res.statusCode, 409);
    }
});

test("manual MPESA payment rejects an active receipt and identifies the invoice", async () => {
    const { prisma } = createPaymentPrisma({
        payments: [{
            id: "payment-existing",
            invoiceId: "invoice-existing",
            activeReceiptCode: "TQ12345678",
            reversal: null,
        }],
    });
    const res = response();
    await createRecordManualPaymentHandler(prisma)(
        {
            params: { id: "invoice-1" },
            user: { id: "admin-1", role: "ADMIN" },
            body: {
                amountCents: 1000,
                method: "MPESA",
                reference: "TQ12345678",
                idempotencyKey: "duplicate-receipt-key",
            },
        },
        res,
    );
    assert.equal(res.statusCode, 409);
    assert.equal(res.body.existingInvoiceId, "invoice-existing");
    assert.equal(res.body.duplicateReceiptCode, "TQ12345678");
});
