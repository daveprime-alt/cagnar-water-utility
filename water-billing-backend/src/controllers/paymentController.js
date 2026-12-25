import { createHash, randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { calculateInvoiceTotals } from "../utils/billing.js";
import { acquireAdvisoryTransactionLock } from "../utils/advisoryLock.js";
import { enqueueSms } from "../utils/sms.js";

const prisma = new PrismaClient();
const PAYMENT_METHODS = new Set(["CASH", "BANK", "MPESA"]);
const MAX_DATABASE_INT = 2_147_483_647;

export class PaymentInputError extends Error {}
export class PaymentConflictError extends Error {
    constructor(message, details = null) {
        super(message);
        this.details = details;
    }
}

function payloadHash(payload) {
    return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

function normalizeReceipt(value) {
    return typeof value === "string"
        ? value.normalize("NFKC").replace(/[\s-]/g, "").toUpperCase()
        : "";
}

function parsePaidAt(value) {
    if (value === undefined || value === null || value === "") return new Date();
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) throw new PaymentInputError("Payment date is invalid.");
    return date;
}

function isPositiveCents(value) {
    return Number.isSafeInteger(value) && value > 0 && value <= MAX_DATABASE_INT;
}

async function lockCustomerLedger(tx, customerId) {
    await acquireAdvisoryTransactionLock(
        tx,
        "water-billing-payment-ledger",
        customerId,
    );
}

async function getLatestNonCancelledInvoice(tx, customerId) {
    return tx.invoice.findFirst({
        where: {
            reading: { is: { customerId } },
            status: { not: "CANCELLED" },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        include: {
            reading: {
                include: { customer: { select: { id: true, phoneNumber: true } } },
            },
        },
    });
}

function handlePaymentError(res, error) {
    if (error instanceof PaymentInputError) {
        return res.status(400).json({ error: error.message });
    }
    if (error instanceof PaymentConflictError) {
        return res.status(409).json({
            error: error.message,
            ...(error.details ? error.details : {}),
        });
    }
    return null;
}

async function reconcileInvoiceAfterPayment(tx, invoice, amountCents) {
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

async function queueManualReceipt(tx, payment, invoice) {
    if (process.env.SMS_ENABLED !== "true") return null;
    const phoneNumber = invoice?.reading?.customer?.phoneNumber;
    if (!phoneNumber) return null;
    return enqueueSms(tx, {
        recipient: phoneNumber,
        notificationType: "payment_receipt",
        deduplicationKey: `payment-received:${payment.id}`,
        templateData: {
            amountCents: payment.amountCents,
            receiptCode: payment.reference || payment.method,
        },
    });
}

export function createRecordManualPaymentHandler(prismaClient = prisma) {
    return async function recordManualPayment(req, res) {
        if (req.user?.role !== "ADMIN") {
            return res.status(403).json({ error: "Only administrators can record payments." });
        }
        const { id } = req.params;
        const { amountCents, paidAt, method, reference, idempotencyKey } = req.body ?? {};
        if (!isPositiveCents(amountCents)) {
            return res.status(400).json({ error: "amountCents must be a positive integer." });
        }
        if (!PAYMENT_METHODS.has(method)) {
            return res.status(400).json({ error: "method must be CASH, BANK, or MPESA." });
        }
        if (typeof idempotencyKey !== "string" || idempotencyKey.trim().length === 0) {
            return res.status(400).json({ error: "idempotencyKey is required." });
        }

        let normalizedReference = typeof reference === "string"
            ? reference.normalize("NFKC").trim().replace(/\s+/g, " ")
            : null;
        if (method === "MPESA") {
            normalizedReference = normalizeReceipt(reference);
            if (!normalizedReference) {
                return res.status(400).json({ error: "A normalised M-Pesa receipt code is required." });
            }
        }

        let paymentDate;
        try {
            paymentDate = parsePaidAt(paidAt);
        } catch (error) {
            const handled = handlePaymentError(res, error);
            if (handled) return handled;
        }

        const hash = payloadHash({
            invoiceId: id,
            amountCents,
            paidAt: paymentDate.toISOString(),
            method,
            reference: normalizedReference,
        });

        try {
            const result = await prismaClient.$transaction(async (tx) => {
                const existing = await tx.payment.findUnique({
                    where: { idempotencyKey: idempotencyKey.trim() },
                });
                if (existing) {
                    if (existing.idempotencyPayloadHash && existing.idempotencyPayloadHash !== hash) {
                        throw new PaymentConflictError("This idempotency key was already used for a different payment.");
                    }
                    return { duplicate: true, payment: existing };
                }

                const selectedInvoice = await tx.invoice.findUnique({
                    where: { id },
                    select: { reading: { select: { customerId: true } } },
                });
                if (!selectedInvoice) throw new PaymentConflictError("Invoice was not found.");

                await lockCustomerLedger(tx, selectedInvoice.reading.customerId);
                const latestInvoice = await getLatestNonCancelledInvoice(
                    tx,
                    selectedInvoice.reading.customerId,
                );
                if (!latestInvoice || latestInvoice.id !== id) {
                    throw new PaymentConflictError(
                        "Payments may be recorded only against the customer's latest non-cancelled invoice.",
                    );
                }
                if (latestInvoice.status === "PENDING_PAYMENT") {
                    throw new PaymentConflictError("This invoice has a pending M-Pesa payment. Reconcile it first.");
                }
                if (latestInvoice.status === "ADMIN_HOLD") {
                    throw new PaymentConflictError("This invoice is on admin hold and cannot accept a payment.");
                }
                if (latestInvoice.status === "PAID") {
                    throw new PaymentConflictError("This is a paid invoice and cannot accept another payment.");
                }
                if (latestInvoice.status !== "UNPAID") {
                    throw new PaymentConflictError("This invoice cannot accept a payment.");
                }

                if (method === "MPESA") {
                    const activeReceipt = await tx.payment.findUnique({
                        where: { activeReceiptCode: normalizedReference },
                    });
                    if (activeReceipt) {
                        throw new PaymentConflictError(
                            `This M-Pesa receipt code is already an active payment on invoice ${activeReceipt.invoiceId ?? "unknown"}.`,
                            {
                                duplicateReceiptCode: normalizedReference,
                                existingInvoiceId: activeReceipt.invoiceId ?? null,
                            },
                        );
                    }
                }

                const dueBeforePayment = Math.max(0, latestInvoice.closingReceivableCents);
                const appliedCents = Math.min(amountCents, dueBeforePayment);
                const creditCents = amountCents - appliedCents;
                const payment = await tx.payment.create({
                    data: {
                        invoiceId: latestInvoice.id,
                        amountCents,
                        paidAt: paymentDate,
                        method,
                        reference: normalizedReference,
                        providerReceiptCode: method === "MPESA" ? normalizedReference : null,
                        activeReceiptCode: method === "MPESA" ? normalizedReference : null,
                        idempotencyKey: idempotencyKey.trim(),
                        idempotencyPayloadHash: hash,
                        recordedById: req.user.id,
                        creditCents,
                        allocations: appliedCents > 0
                            ? {
                                create: {
                                    id: randomUUID(),
                                    invoiceId: latestInvoice.id,
                                    amountCents: appliedCents,
                                },
                            }
                            : undefined,
                    },
                });
                const updatedInvoice = await reconcileInvoiceAfterPayment(
                    tx,
                    latestInvoice,
                    amountCents,
                );
                if (creditCents > 0) {
                    await tx.customerAccountLedger.upsert({
                        where: { customerId: latestInvoice.reading.customerId },
                        create: { customerId: latestInvoice.reading.customerId, creditCents },
                        update: { creditCents: { increment: creditCents } },
                    });
                }
                return { duplicate: false, payment, invoice: updatedInvoice };
            });

            if (result.duplicate) {
                return res.status(200).json({
                    message: "The payment was already recorded.",
                    payment: result.payment,
                    duplicate: true,
                });
            }

            try {
                await prismaClient.$transaction(async (tx) => {
                    const invoice = await tx.invoice.findUnique({
                        where: { id: result.invoice.id },
                        include: { reading: { include: { customer: { select: { phoneNumber: true } } } } },
                    });
                    await queueManualReceipt(tx, result.payment, invoice);
                });
            } catch (smsError) {
                console.error("Payment receipt SMS could not be queued.", smsError);
            }

            return res.status(201).json({
                message: "Payment recorded.",
                payment: result.payment,
                invoice: result.invoice,
            });
        } catch (error) {
            const handled = handlePaymentError(res, error);
            if (handled) return handled;
            console.error("Manual payment recording failed:", error);
            return res.status(500).json({ error: "Payment could not be recorded." });
        }
    };
}
