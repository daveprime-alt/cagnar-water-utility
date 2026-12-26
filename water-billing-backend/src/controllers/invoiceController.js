import { PrismaClient } from "@prisma/client";
import { createInitiateMpesaPaymentHandler } from "../services/mpesaPayment.js";
import { acquireAdvisoryTransactionLock } from "../utils/advisoryLock.js";

const prisma = new PrismaClient();

export const getInvoiceById = async (req, res) => {
    const { id } = req.params;
    try {
        const invoice = await prisma.invoice.findUnique({
            where: { id },
            include: { reading: { include: { customer: true } } },
        });
        if (!invoice) {
            return res.status(404).json({ error: "Invoice document not found." });
        }
        return res.status(200).json(invoice);
    } catch (error) {
        console.error("Failed to load invoice:", error);
        return res.status(500).json({ error: "Internal server error fetching invoice." });
    }
};

export const getAllInvoices = async (_req, res) => {
    try {
        const invoices = await prisma.invoice.findMany({
            orderBy: { createdAt: "desc" },
            include: {
                reading: {
                    include: {
                        customer: {
                            select: {
                                firstName: true,
                                lastName: true,
                                phoneNumber: true,
                                location: true,
                            },
                        },
                    },
                },
                payments: {
                    include: {
                        reversal: true,
                        recordedBy: {
                            select: { id: true, firstName: true, lastName: true },
                        },
                    },
                    orderBy: { paidAt: "asc" },
                },
                deficitApplications: {
                    include: { deficit: true },
                },
            },
        });
        return res.status(200).json(invoices.map((invoice) => {
            const activePayments = invoice.payments.filter((payment) => !payment.reversal);
            const amountPaidCents = activePayments.reduce(
                (sum, payment) => sum + payment.amountCents,
                0,
            );
            return {
                ...invoice,
                amountPaidCents: invoice.status === "PAID"
                    && activePayments.length === 0
                    && invoice.payments.length === 0
                    ? null
                    : amountPaidCents,
                balanceCents: invoice.closingReceivableCents,
                legacyPaidDetails: invoice.status === "PAID"
                    && activePayments.length === 0
                    && invoice.payments.length === 0
                    ? "Existing PAID invoice with no known payment or M-Pesa receipt."
                    : null,
            };
        }));
    } catch (error) {
        console.error("Error in getAllInvoices:", error);
        return res.status(500).json({ error: "Failed to retrieve master invoice tracking lists." });
    }
};

export function createGetCustomerInvoicesHandler(prismaClient = prisma) {
    return async function getCustomerInvoices(req, res) {
        try {
            const invoices = await prismaClient.invoice.findMany({
                where: { reading: { customerId: req.user.id } },
                orderBy: { createdAt: "desc" },
                include: {
                    reading: { select: { unitsConsumed: true } },
                    payments: { include: { reversal: true }, orderBy: { paidAt: "asc" } },
                },
            });
            return res.status(200).json(invoices.map(({ reading, payments, ...invoice }) => {
                const activePayments = (payments ?? []).filter((payment) => !payment.reversal);
                const amountPaidCents = activePayments.reduce(
                    (sum, payment) => sum + payment.amountCents,
                    0,
                );
                return {
                    ...invoice,
                    consumptionUnits: reading?.unitsConsumed ?? null,
                    amountPaidCents: invoice.status === "PAID"
                        && activePayments.length === 0
                        && (payments ?? []).length === 0
                        ? null
                        : amountPaidCents,
                    balanceCents: invoice.closingReceivableCents,
                };
            }));
        } catch (error) {
            console.error("Error in getCustomerInvoices:", error);
            return res.status(500).json({ error: "Failed to retrieve personal billing accounts." });
        }
    };
}

export const getCustomerInvoices = createGetCustomerInvoicesHandler();

export const initiateMpesaPayment = createInitiateMpesaPaymentHandler({
    prismaClient: prisma,
});

export const cancelInvoice = async (req, res) => {
    const { id } = req.params;
    try {
        const cancelledBill = await prisma.invoice.update({
            where: { id },
            data: { status: "CANCELLED" },
        });
        return res.status(200).json({
            message: "Invoice state explicitly cancelled by Admin parameters.",
            cancelledBill,
        });
    } catch (error) {
        console.error("Failed to cancel invoice:", error);
        return res.status(500).json({
            error: "Failed to apply cancellation adjustments to target document indexes.",
        });
    }
};

export function createDeleteInvoiceHandler(prismaClient = prisma) {
    return async function deleteInvoice(req, res) {
        if (req.user?.role !== "ADMIN") {
            return res.status(403).json({ error: "Only administrators may delete invoices." });
        }

        const { id } = req.params;
        if (!id) {
            return res.status(400).json({ error: "An invoice ID is required." });
        }

        try {
            const result = await prismaClient.$transaction(async (tx) => {
                const initialInvoice = await tx.invoice.findUnique({
                    where: { id },
                    select: {
                        id: true,
                        reading: {
                            select: { customerId: true },
                        },
                    },
                });
                if (!initialInvoice) return { notFound: true };

                await acquireAdvisoryTransactionLock(
                    tx,
                    "water-billing-reading-sequence",
                    initialInvoice.reading.customerId,
                );
                await tx.$queryRaw`SELECT "id" FROM "Invoice" WHERE "id" = ${id} FOR UPDATE`;

                const invoice = await tx.invoice.findUnique({
                    where: { id },
                    select: {
                        id: true,
                        status: true,
                        paymentCreditsCents: true,
                        reading: {
                            select: { id: true, customerId: true, dateRead: true },
                        },
                        payments: { select: { id: true } },
                        mpesaTransactions: { select: { id: true } },
                        creditApplications: { select: { id: true } },
                        deficitApplications: { select: { id: true } },
                    },
                });
                if (!invoice) return { notFound: true };
                if (!["UNPAID", "ADMIN_HOLD"].includes(invoice.status)) {
                    return { blocked: "Only unpaid or held invoices can be deleted." };
                }

                const [paymentAllocation, originatingDeficit, laterReading] = await Promise.all([
                    tx.paymentAllocation.findFirst({
                        where: { invoiceId: id },
                        select: { id: true },
                    }),
                    tx.ledgerDeficit.findFirst({
                        where: { originInvoiceId: id },
                        select: { id: true },
                    }),
                    tx.meterReading.findFirst({
                        where: {
                            customerId: invoice.reading.customerId,
                            OR: [
                                { dateRead: { gt: invoice.reading.dateRead } },
                                {
                                    dateRead: invoice.reading.dateRead,
                                    id: { gt: invoice.reading.id },
                                },
                            ],
                        },
                        select: { id: true },
                    }),
                ]);

                const hasFinancialHistory = invoice.paymentCreditsCents > 0
                    || invoice.payments.length > 0
                    || invoice.mpesaTransactions.length > 0
                    || invoice.creditApplications.length > 0
                    || invoice.deficitApplications.length > 0
                    || paymentAllocation
                    || originatingDeficit;
                if (hasFinancialHistory) {
                    return {
                        blocked: "This invoice has payment or ledger history and cannot be deleted.",
                    };
                }
                if (laterReading) {
                    return {
                        blocked: "A later reading depends on this invoice's balance. Cancel it instead of deleting it.",
                    };
                }

                await tx.invoice.delete({ where: { id } });
                return { deleted: true };
            });

            if (result.notFound) {
                return res.status(404).json({ error: "Invoice was not found." });
            }
            if (result.blocked) {
                return res.status(409).json({ error: result.blocked });
            }
            return res.status(200).json({ message: "Invoice deleted." });
        } catch (error) {
            if (error?.code === "P2003" || error?.code === "P2014") {
                return res.status(409).json({
                    error: "This invoice now has linked records and cannot be deleted.",
                });
            }
            console.error("Failed to delete invoice:", error);
            return res.status(500).json({ error: "Failed to delete invoice." });
        }
    };
}

export const deleteInvoice = createDeleteInvoiceHandler();
