export async function getInvoiceDeletionBlockReason(tx, invoiceId, invoice) {
    if (!["UNPAID", "ADMIN_HOLD"].includes(invoice.status)) {
        return "Only unpaid or held invoices can be deleted.";
    }

    const [paymentAllocation, originatingDeficit] = await Promise.all([
        tx.paymentAllocation.findFirst({
            where: { invoiceId },
            select: { id: true },
        }),
        tx.ledgerDeficit.findFirst({
            where: { originInvoiceId: invoiceId },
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

    return hasFinancialHistory
        ? "This invoice has payment or ledger history and cannot be deleted."
        : null;
}
