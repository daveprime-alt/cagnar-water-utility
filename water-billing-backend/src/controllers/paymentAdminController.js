import { PrismaClient } from "@prisma/client";
import { calculateInvoiceTotals } from "../utils/billing.js";
import { enqueueSms } from "../utils/sms.js";
import { randomUUID } from "node:crypto";
import { PaymentConflictError } from "./paymentController.js";

const prisma = new PrismaClient();

function normalizeReceipt(value) {
    return typeof value === "string"
        ? value.normalize("NFKC").replace(/[\s-]/g, "").toUpperCase()
        : "";
}

async function queueReceipt(tx, payment, invoice) {
    if (process.env.SMS_ENABLED !== "true") return null;
    const phoneNumber = invoice?.reading?.customer?.phoneNumber;
    if (!phoneNumber) return null;
    return enqueueSms(tx, {
        recipient: phoneNumber,
        notificationType: "payment_receipt",
        deduplicationKey: `payment-received:${payment.id}`,
        templateData: {
            amountCents: payment.amountCents,
            receiptCode: payment.reference,
        },
    });
}

async function reconcileInvoice(tx, invoice, amountCents) {
    const totals = calculateInvoiceTotals(
        invoice.currentBillCents,
        invoice.openingReceivableCents,
        invoice.kplcAdjustmentCents,
        (invoice.paymentCreditsCents ?? 0) + amountCents,
        invoice.unitRateCents,
    );
    return tx.invoice.update({
        where: { id: invoice.id },
        data: {
            paymentCreditsCents: totals.paymentCreditsCents,
            closingReceivableCents: totals.closingReceivableCents,
            status: totals.closingReceivableCents <= 0 ? "PAID" : "UNPAID",
        },
    });
}

export function createGetInvoicePaymentHistoryHandler(prismaClient = prisma) {
    return async function getInvoicePaymentHistory(req, res) {
        const { id } = req.params;
        try {
            const invoice = await prismaClient.invoice.findUnique({
                where: { id },
                include: {
                    payments: {
                        include: {
                            reversal: {
                                include: {
                                    reversedBy: {
                                        select: { id: true, firstName: true, lastName: true },
                                    },
                                },
                            },
                            recordedBy: {
                                select: { id: true, firstName: true, lastName: true },
                            },
                        },
                        orderBy: { paidAt: "asc" },
                    },
                    deficitApplications: {
                        include: {
                            deficit: {
                                include: {
                                    createdBy: {
                                        select: { id: true, firstName: true, lastName: true },
                                    },
                                },
                            },
                        },
                    },
                },
            });
            if (!invoice) return res.status(404).json({ error: "Invoice not found." });
            const activePayments = invoice.payments.filter((payment) => !payment.reversal);
            const amountPaidCents = activePayments.reduce(
                (sum, payment) => sum + payment.amountCents,
                0,
            );
            const legacy = invoice.status === "PAID"
                && activePayments.length === 0
                && invoice.payments.length === 0;
            return res.status(200).json({
                invoiceId: invoice.id,
                amountDueCents: invoice.currentBillCents
                    + (invoice.kplcAdjustmentCents ?? 0)
                    + (invoice.openingReceivableCents ?? 0),
                amountPaidCents: legacy ? null : amountPaidCents,
                balanceCents: invoice.closingReceivableCents,
                legacyPaidDetails: legacy
                    ? "Existing PAID invoice with no known payment or M-Pesa receipt."
                    : null,
                payments: invoice.payments.map((payment) => ({
                    id: payment.id,
                    amountCents: payment.amountCents,
                    paidAt: payment.paidAt,
                    method: payment.method,
                    reference: payment.reference,
                    recordedBy: payment.recordedBy,
                    reversed: Boolean(payment.reversal),
                    reversal: payment.reversal
                        ? {
                            reason: payment.reversal.reason,
                            reversedAt: payment.reversal.reversedAt,
                            reversedBy: payment.reversal.reversedBy,
                        }
                        : null,
                })),
                deficits: invoice.deficitApplications.map((application) => ({
                    id: application.deficit.id,
                    amountCents: application.amountCents,
                    reason: application.deficit.reason,
                    createdAt: application.deficit.createdAt,
                    createdBy: application.deficit.createdBy,
                })),
            });
        } catch (error) {
            console.error("Failed to load invoice payment history:", error);
            return res.status(500).json({ error: "Failed to load payment history." });
        }
    };
}

export function createReleasePendingMpesaHandler(prismaClient = prisma) {
    return async function releasePendingMpesa(req, res) {
        if (req.user?.role !== "ADMIN") {
            return res.status(403).json({ error: "Only administrators can reconcile M-Pesa payments." });
        }
        const { id } = req.params;
        const reason = typeof req.body?.reason === "string"
            ? req.body.reason.normalize("NFKC").trim()
            : "";
        if (reason.length < 3 || reason.length > 500) {
            return res.status(400).json({ error: "reason must be between 3 and 500 characters." });
        }
        try {
            const result = await prismaClient.$transaction(async (tx) => {
                const transaction = await tx.mPesaTransaction.findFirst({
                    where: { invoiceId: id, reconciliationStatus: "PENDING" },
                    orderBy: { createdAt: "desc" },
                });
                if (!transaction) {
                    throw new PaymentConflictError("No pending M-Pesa transaction exists for this invoice.");
                }
                await tx.mPesaTransaction.update({
                    where: { id: transaction.id },
                    data: {
                        reconciliationStatus: "RELEASED",
                        releasedAt: new Date(),
                        releasedById: req.user.id,
                        releaseReason: reason,
                    },
                });
                const updated = await tx.invoice.updateMany({
                    where: { id, status: "PENDING_PAYMENT" },
                    data: { status: "UNPAID" },
                });
                if (updated.count !== 1) {
                    throw new PaymentConflictError("The invoice is no longer pending M-Pesa payment.");
                }
                return transaction;
            });
            return res.status(200).json({
                message: "Pending M-Pesa transaction released for reconciliation.",
                transactionId: result.id,
            });
        } catch (error) {
            if (error instanceof PaymentConflictError) {
                return res.status(409).json({ error: error.message });
            }
            console.error("M-Pesa release failed:", error);
            return res.status(500).json({ error: "M-Pesa transaction could not be released." });
        }
    };
}

export function createConfirmPendingMpesaHandler(prismaClient = prisma) {
    return async function confirmPendingMpesa(req, res) {
        if (req.user?.role !== "ADMIN") {
            return res.status(403).json({ error: "Only administrators can reconcile M-Pesa payments." });
        }
        const { id } = req.params;
        const receiptCode = normalizeReceipt(req.body?.receiptCode);
        if (!receiptCode) {
            return res.status(400).json({ error: "A normalised M-Pesa receipt code is required." });
        }
        try {
            const result = await prismaClient.$transaction(async (tx) => {
                const transaction = await tx.mPesaTransaction.findFirst({
                    where: {
                        invoiceId: id,
                        reconciliationStatus: { in: ["PENDING", "RELEASED"] },
                    },
                    orderBy: { createdAt: "desc" },
                });
                if (!transaction) {
                    throw new PaymentConflictError("No reconcilable M-Pesa transaction exists for this invoice.");
                }
                if (transaction.paymentId) {
                    throw new PaymentConflictError("This M-Pesa transaction is already confirmed.");
                }
                const activeReceipt = await tx.payment.findUnique({
                    where: { activeReceiptCode: receiptCode },
                });
                if (activeReceipt) {
                    await tx.mPesaTransaction.update({
                        where: { id: transaction.id },
                        data: {
                            reconciliationStatus: "CONFIRMED",
                            mpesaReceiptCode: receiptCode,
                            paymentId: activeReceipt.id,
                        },
                    });
                    return { payment: activeReceipt, duplicate: true };
                }
                const invoice = await tx.invoice.findUnique({
                    where: { id },
                    include: { reading: { select: { customerId: true } } },
                });
                if (!invoice) throw new PaymentConflictError("Invoice was not found.");
                const creditCents = Math.max(
                    0,
                    transaction.amountCents - invoice.closingReceivableCents,
                );
                const payment = await tx.payment.create({
                    data: {
                        invoiceId: id,
                        amountCents: transaction.amountCents,
                        paidAt: new Date(),
                        method: "MPESA",
                        reference: receiptCode,
                        providerReceiptCode: receiptCode,
                        activeReceiptCode: receiptCode,
                        idempotencyKey: `mpesa-confirm:${transaction.id}`,
                        recordedById: req.user.id,
                        creditCents,
                        allocations: {
                            create: {
                                id: randomUUID(),
                                invoiceId: id,
                                amountCents: Math.min(
                                    transaction.amountCents,
                                    invoice.closingReceivableCents,
                                ),
                            },
                        },
                    },
                });
                await reconcileInvoice(tx, invoice, transaction.amountCents);
                if (creditCents > 0) {
                    await tx.customerAccountLedger.upsert({
                        where: { customerId: invoice.reading.customerId },
                        create: { customerId: invoice.reading.customerId, creditCents },
                        update: { creditCents: { increment: creditCents } },
                    });
                }
                await tx.mPesaTransaction.update({
                    where: { id: transaction.id },
                    data: {
                        reconciliationStatus: "CONFIRMED",
                        mpesaReceiptCode: receiptCode,
                        paymentId: payment.id,
                    },
                });
                return { payment, duplicate: false };
            });
            if (!result.duplicate) {
                try {
                    await prismaClient.$transaction(async (tx) => {
                        const invoice = await tx.invoice.findUnique({
                            where: { id },
                            include: { reading: { include: { customer: { select: { phoneNumber: true } } } } },
                        });
                        await queueReceipt(tx, result.payment, invoice);
                    });
                } catch (smsError) {
                    console.error("M-Pesa confirmation receipt SMS could not be queued.", smsError);
                }
            }
            return res.status(200).json({
                message: result.duplicate
                    ? "M-Pesa transaction was already represented by an active payment."
                    : "M-Pesa transaction confirmed.",
                payment: result.payment,
            });
        } catch (error) {
            if (error instanceof PaymentConflictError) {
                return res.status(409).json({ error: error.message });
            }
            console.error("M-Pesa confirmation failed:", error);
            return res.status(500).json({ error: "M-Pesa transaction could not be confirmed." });
        }
    };
}
