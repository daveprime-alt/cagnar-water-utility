const SMS_BRAND = "CAGNAR FARMS";

export function formatNairobiDate(date) {
    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Africa/Nairobi",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).formatToParts(date);
    const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    return `${values.year}-${values.month}-${values.day}`;
}

function formatAmount(amountCents) {
    if (!Number.isSafeInteger(amountCents) || amountCents < 0) {
        throw new Error("SMS amount must be a non-negative integer number of cents.");
    }
    return `KSh ${(amountCents / 100).toFixed(2)}`;
}

function formatBillingPeriod(billingMonth) {
    const match = /^(\d{4})-(\d{2})$/.exec(billingMonth);
    if (!match) return billingMonth;
    const month = new Intl.DateTimeFormat("en", { month: "short", timeZone: "UTC" })
        .format(new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1)))
        .toUpperCase();
    return `${month}-${match[1]}`;
}

function formatInvoiceDueDate(dueDate) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dueDate);
    if (match) return `${match[2]}/${match[3]}/${match[1]}`;
    const date = new Date(dueDate);
    if (Number.isNaN(date.getTime())) throw new Error("SMS due date is invalid.");
    const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "Africa/Nairobi",
        month: "2-digit",
        day: "2-digit",
        year: "numeric",
    }).formatToParts(date);
    const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    return `${values.month}/${values.day}/${values.year}`;
}

export function getCustomerPortalUrl(configuration = process.env) {
    const value = configuration.CUSTOMER_PORTAL_URL?.trim();
    if (!value) return null;

    let parsed;
    try {
        parsed = new URL(value);
    } catch {
        throw new Error("CUSTOMER_PORTAL_URL must be a valid absolute URL.");
    }
    if (
        parsed.protocol !== "https:"
        && !(configuration.NODE_ENV !== "production" && parsed.protocol === "http:" && ["localhost", "127.0.0.1"].includes(parsed.hostname))
    ) {
        throw new Error("CUSTOMER_PORTAL_URL must use HTTPS outside local development.");
    }
    return parsed.toString().replace(/\/$/, "");
}

export function buildSmsMessage(notificationType, data, portalUrl) {
    switch (notificationType) {
        case "new_bill":
            return [
                `Dear ${data.customerName.toUpperCase()}`,
                `Acc No: ${data.accountNumber}`,
                `Period: ${formatBillingPeriod(data.billingMonth)}`,
                `Prev Read: ${data.previousReading}`,
                `Cur Read: ${data.currentReading}`,
                `Consumption: ${data.consumptionUnits}`,
                `Total Monthly Bill:Ksh ${(data.amountCents / 100).toFixed(2)}`,
                `Due Date: ${formatInvoiceDueDate(data.dueDate)}`,
                "Mpesa -BUY GOODS - TILL NO. 9361245",
                "CAGNAR FARM",
            ].join("\n");
        case "payment_receipt":
            return `${SMS_BRAND}: Payment of ${formatAmount(data.amountCents)} received. M-Pesa receipt: ${data.receiptCode}. Thank you.`;
        case "overdue_reminder":
            return `${SMS_BRAND}: Your ${data.billingMonth} bill of ${formatAmount(data.amountCents)} was due ${data.dueDate}. Pay: ${portalUrl || "{{CUSTOMER_PORTAL_URL}}"}`;
        case "admin_announcement":
            return `${SMS_BRAND}: ${data.message.trim()} Details: ${portalUrl || "{{CUSTOMER_PORTAL_URL}}"}`;
        default:
            return data.message;
    }
}

export async function enqueueSms(tx, {
    recipient,
    notificationType,
    deduplicationKey,
    templateData,
    scheduledAt = new Date(),
    campaignId = null,
}) {
    if (!recipient || !deduplicationKey) return null;
    const portalUrl = getCustomerPortalUrl();
    const message = buildSmsMessage(notificationType, templateData, portalUrl);

    return tx.sMSQueue.upsert({
        where: { deduplicationKey },
        create: {
            recipient,
            message,
            notificationType,
            deduplicationKey,
            templateData,
            scheduledAt,
            nextAttemptAt: scheduledAt,
            campaignId,
        },
        update: {},
    });
}
