import { PrismaClient } from "@prisma/client";
import { calculateInvoiceTotals } from "../utils/billing.js";
import { acquireAdvisoryTransactionLock } from "../utils/advisoryLock.js";
import { PaymentConflictError } from "./paymentController.js";

const prisma = new PrismaClient();

export function createReversePaymentHandler(prismaClient = prisma) {
    return async function reversePayment(req, res) {
        if (req.user?.role !== "ADMIN") {
            return res.status(403).json({ error: "Only administrators can reverse payments." });
        }
        const { paymentId } = req.params;
        const reason = typeof req.body?.reason === "string"
            ? req.body.reason.normalize("NFKC").trim()
            : "";
        if (reason.length < 3 || reason.length > 500) {
            return res.status(400).json({ error: "reason must be between 3 and 500 characters." });
        }

        try {
            const result = await prismaClient.$transaction(async (tx) => {
                const payment = await tx.payment.findUnique({
                    where: { id: paymentId },
                    include: {
                        invoice: { include: { reading: true } },
                        allocations: true,
                        reversal: true,
                        creditApplications: true,
                        mpesaTransaction: true,
                    },
                });
                if (!payment) throw new PaymentConflictError("Payment was not found.");
                if (payment.reversal) {
                    throw new PaymentConflictError("This payment has already been reversed.");
                }

                const customerId = payment.invoice.reading.customerId;
                await acquireAdvisoryTransactionLock(
                    tx,
                    "water-billing-payment-ledger",
                    customerId,
                );
                const reversal = await tx.paymentReversal.create({
                    data: {
                        paymentId: payment.id,
                        reason,
                        reversedById: req.user.id,
                    },
                });
                await tx.payment.update({
                    where: { id: payment.id },
                    data: { activeReceiptCode: null },
                });

                let deficitCents = 0;
                for (const allocation of payment.allocations) {
                    const invoice = await tx.invoice.findUnique({
                        where: { id: allocation.invoiceId },
                    });
                    if (!invoice) continue;
                    if (invoice.status === "PAID") {
                        deficitCents += allocation.amountCents;
                        continue;
                    }
                    if (invoice.status === "UNPAID") {
                        const totals = calculateInvoiceTotals(
                            invoice.currentBillCents,
                            invoice.openingReceivableCents,
                            invoice.kplcAdjustmentCents,
                            Math.max(0, (invoice.paymentCreditsCents ?? 0) - allocation.amountCents),
                            invoice.unitRateCents,
                        );
                        await tx.invoice.update({
                            where: { id: invoice.id },
                            data: {
                                paymentCreditsCents: totals.paymentCreditsCents,
                                closingReceivableCents: totals.closingReceivableCents,
                                status: totals.closingReceivableCents <= 0 ? "PAID" : "UNPAID",
                            },
                        });
                        deficitCents += allocation.amountCents;
                    }
                }

                if (payment.creditCents > 0) {
                    await tx.customerAccountLedger.upsert({
                        where: { customerId },
                        create: { customerId, creditCents: 0 },
                        update: { creditCents: { decrement: payment.creditCents } },
                    });
                    await tx.creditApplication.deleteMany({ where: { paymentId: payment.id } });
                    deficitCents += payment.creditCents;
                }

                let deficit = null;
                if (deficitCents > 0) {
                    deficit = await tx.ledgerDeficit.create({
                        data: {
                            customerId,
                            originPaymentId: payment.id,
                            reversalId: reversal.id,
                            originInvoiceId: payment.invoiceId,
                            amountCents: deficitCents,
                            reason,
                            createdById: req.user.id,
                        },
                    });
                    const latest = await tx.invoice.findFirst({
                        where: {
                            reading: { is: { customerId } },
                            status: { not: "CANCELLED" },
                        },
                        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
                    });
                    if (latest?.status === "UNPAID") {
                        await tx.ledgerDeficitApplication.create({
                            data: {
                                deficitId: deficit.id,
                                invoiceId: latest.id,
                                amountCents: deficitCents,
                            },
                        });
                        await tx.invoice.update({
                            where: { id: latest.id },
                            data: {
                                openingReceivableCents:
                                    (latest.openingReceivableCents ?? 0) + deficitCents,
                                closingReceivableCents:
                                    latest.closingReceivableCents + deficitCents,
                            },
                        });
                    }
                }

                return { reversal, deficit };
            });

            try {
                await prismaClient.sMSQueue.updateMany({
                    where: {
                        deduplicationKey: `payment-received:${paymentId}`,
                        status: "PENDING",
                    },
                    data: {
                        status: "CANCELLED",
                        cancelledAt: new Date(),
                        errorMessage: "Cancelled because the payment was reversed.",
                    },
                });
            } catch (smsError) {
                console.error("Payment reversal SMS cancellation failed.", smsError);
            }

            return res.status(200).json({
                message: "Payment reversed.",
                reversal: result.reversal,
                deficit: result.deficit,
            });
        } catch (error) {
            if (error instanceof PaymentConflictError) {
                return res.status(409).json({ error: error.message });
            }
            console.error("Payment reversal failed:", error);
            return res.status(500).json({ error: "Payment could not be reversed." });
        }
    };
}
