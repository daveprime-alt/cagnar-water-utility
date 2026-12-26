import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import {
    CustomerImportInputError,
    normalizeCustomerNameKey,
    parseCustomerWorkbook,
} from "../utils/customerImport.js";
import {
    calculateConsumption,
    calculateInvoiceTotals,
    evaluateUsageSpike,
} from "../utils/billing.js";
import { acquireAdvisoryTransactionLock } from "../utils/advisoryLock.js";

const prisma = new PrismaClient();

function generateAccountNumber(location) {
    const villagePrefix = String(location ?? "")
        .normalize("NFKD")
        .replace(/[^a-z]/gi, "")
        .slice(0, 3)
        .toUpperCase() || "GEN";
    return `WTR-${villagePrefix}-${randomUUID().replaceAll("-", "").slice(0, 8).toUpperCase()}`;
}

function getCurrentBillingPeriod(now) {
    const year = now.getUTCFullYear();
    const monthIndex = now.getUTCMonth();
    return {
        billingMonth: `${year}-${String(monthIndex + 1).padStart(2, "0")}`,
        startOfMonth: new Date(Date.UTC(year, monthIndex, 1)),
        startOfNextMonth: new Date(Date.UTC(year, monthIndex + 1, 1)),
    };
}

function nameSearchMatcher(customer) {
    const tokens = [customer.firstName, customer.middleName, customer.lastName]
        .filter(Boolean)
        .flatMap((part) => part.normalize("NFKC").trim().split(/\s+/))
        .filter(Boolean);
    return {
        AND: tokens.map((token) => ({
            OR: [
                { firstName: { contains: token, mode: "insensitive" } },
                { middleName: { contains: token, mode: "insensitive" } },
                { lastName: { contains: token, mode: "insensitive" } },
            ],
        })),
    };
}

async function importReadingsAndInvoices(req, res, rows, prismaClient) {
    if (!req.user?.id) {
        return res.status(401).json({ error: "An authenticated administrator is required for billing imports." });
    }

    const now = new Date();
    const { billingMonth, startOfMonth, startOfNextMonth } = getCurrentBillingPeriod(now);
    const dueDate = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);
    const skippedDetails = [];
    const phoneWarnings = [];
    const balanceMismatches = [];
    const seenNames = new Set();
    let recordsImported = 0;
    let readingsImported = 0;
    let invoicesCreated = 0;

    for (const row of rows) {
        const name = [row.firstName, row.middleName, row.lastName].filter(Boolean).join(" ");
        if (row.phoneIssue) phoneWarnings.push({ name, reason: row.phoneIssue });
        if (row.error || row.readingError) {
            skippedDetails.push({
                rowNumber: row.rowNumber,
                reason: row.error || row.readingError,
            });
            continue;
        }
        const nameKey = normalizeCustomerNameKey(row);
        if (seenNames.has(nameKey)) {
            skippedDetails.push({
                rowNumber: row.rowNumber,
                reason: "This customer appears more than once in the billing spreadsheet.",
            });
            continue;
        }
        seenNames.add(nameKey);

        try {
            const result = await prismaClient.$transaction(async (tx) => {
                const candidates = await tx.user.findMany({
                    where: nameSearchMatcher(row),
                    select: {
                        id: true,
                        firstName: true,
                        middleName: true,
                        lastName: true,
                        phoneNumber: true,
                        role: true,
                    },
                });
                const matches = candidates.filter(
                    (user) => normalizeCustomerNameKey(user) === nameKey,
                );
                if (matches.length > 1) return { skipped: "More than one account has this customer name." };
                let customer = matches[0];
                if (customer && customer.role !== "CONSUMER") {
                    return { skipped: "The matching account is not a consumer account." };
                }
                if (
                    customer
                    && row.phoneNumber
                    && customer.phoneNumber
                    && row.phoneNumber !== customer.phoneNumber
                ) {
                    return { skipped: "The customer name matches an account with a different phone number." };
                }
                if (!customer && row.phoneNumber) {
                    const phoneOwner = await tx.user.findUnique({
                        where: { phoneNumber: row.phoneNumber },
                        select: { id: true },
                    });
                    if (phoneOwner) {
                        return { skipped: "This phone number belongs to a different account." };
                    }
                }
                if (!customer) {
                    customer = await tx.user.create({
                        data: {
                            accountNumber: generateAccountNumber(row.location),
                            firstName: row.firstName,
                            middleName: row.middleName,
                            lastName: row.lastName,
                            phoneNumber: row.phoneNumber,
                            passwordHash: null,
                            role: "CONSUMER",
                            location: row.location,
                        },
                        select: { id: true },
                    });
                }

                await acquireAdvisoryTransactionLock(
                    tx,
                    "water-billing-reading-sequence",
                    customer.id,
                );
                const existingReading = await tx.meterReading.findFirst({
                    where: {
                        customerId: customer.id,
                        dateRead: { gte: startOfMonth, lt: startOfNextMonth },
                    },
                    select: { id: true },
                });
                if (existingReading) {
                    return { skipped: "A meter reading already exists for this customer this month." };
                }

                const calculation = calculateConsumption(
                    row.reading.previousReading,
                    row.reading.currentReading,
                );
                const previousMonthStart = new Date(Date.UTC(
                    startOfMonth.getUTCFullYear(),
                    startOfMonth.getUTCMonth() - 3,
                    1,
                ));
                const previousReadings = await tx.meterReading.findMany({
                    where: {
                        customerId: customer.id,
                        dateRead: { gte: previousMonthStart, lt: startOfMonth },
                    },
                    orderBy: [{ dateRead: "desc" }, { id: "desc" }],
                    select: { unitsConsumed: true },
                });
                const usageSpike = evaluateUsageSpike(
                    calculation.unitsConsumed,
                    previousReadings.map((reading) => reading.unitsConsumed),
                );
                const totals = calculateInvoiceTotals(
                    row.reading.currentBillCents,
                    row.reading.previousBalanceCents,
                    0,
                    0,
                );
                const reading = await tx.meterReading.create({
                    data: {
                        customerId: customer.id,
                        readerId: req.user.id,
                        previousReading: calculation.previousReading,
                        currentReading: calculation.currentReading,
                        unitsConsumed: calculation.unitsConsumed,
                        isRollover: calculation.isRollover,
                        dateRead: now,
                    },
                });
                const invoice = await tx.invoice.create({
                    data: {
                        readingId: reading.id,
                        ...totals,
                        unitRateCents: null,
                        closingReceivableCents: row.reading.totalReceivableCents,
                        status: usageSpike.onHold
                            ? "ADMIN_HOLD"
                            : row.reading.totalReceivableCents <= 0
                                ? "PAID"
                                : "UNPAID",
                        billingMonth,
                        dueDate,
                    },
                });

                return {
                    customerCreated: matches.length === 0,
                    createdReading: true,
                    invoice,
                    calculatedReceivableCents: totals.closingReceivableCents,
                };
            });

            if (result.skipped) {
                skippedDetails.push({ rowNumber: row.rowNumber, reason: result.skipped });
                continue;
            }
            if (result.customerCreated) recordsImported += 1;
            readingsImported += 1;
            invoicesCreated += 1;
            if (result.calculatedReceivableCents !== result.invoice.closingReceivableCents) {
                balanceMismatches.push({
                    rowNumber: row.rowNumber,
                    name,
                    calculatedKsh: result.calculatedReceivableCents / 100,
                    importedKsh: result.invoice.closingReceivableCents / 100,
                });
            }
        } catch (error) {
            console.error(`Billing spreadsheet import failed on row ${row.rowNumber}:`, error);
            skippedDetails.push({
                rowNumber: row.rowNumber,
                reason: "The row could not be saved; verify the readings, amounts, and account data.",
            });
        }
    }

    return res.status(200).json({
        message: "Billing spreadsheet import completed.",
        billingMonth,
        recordsProcessed: rows.length,
        recordsImported,
        readingsImported,
        invoicesCreated,
        recordsSkipped: skippedDetails.length,
        phoneWarnings,
        skippedDetails,
        balanceMismatches,
    });
}

export function createImportCustomersHandler(prismaClient = prisma) {
    return async function importCustomers(req, res) {
    if (!req.file) {
        return res.status(400).json({ error: "No spreadsheet file was uploaded." });
    }

    let rows;
    try {
        rows = await parseCustomerWorkbook(req.file.buffer);
    } catch (error) {
        if (error instanceof CustomerImportInputError) {
            return res.status(400).json({ error: error.message });
        }
        console.error("Failed to parse customer import workbook:", error);
        return res.status(400).json({ error: "The uploaded spreadsheet could not be parsed." });
    }

    if (rows.some((row) => row.billingImport)) {
        return importReadingsAndInvoices(req, res, rows, prismaClient);
    }

    const skippedDetails = [];
    const phoneWarnings = [];
    const candidateRows = [];
    const seenPhoneNumbers = new Set();
    const seenCustomersByName = new Map();

    for (const row of rows) {
        if (row.error) {
            skippedDetails.push({ rowNumber: row.rowNumber, reason: row.error });
            continue;
        }
        if (row.phoneIssue) {
            phoneWarnings.push({
                name: [row.firstName, row.middleName, row.lastName].filter(Boolean).join(" "),
                reason: row.phoneIssue,
            });
        }
        if (row.phoneNumber && seenPhoneNumbers.has(row.phoneNumber)) {
            skippedDetails.push({
                rowNumber: row.rowNumber,
                reason: "This phone number appears more than once in the spreadsheet.",
            });
            continue;
        }
        if (row.phoneNumber) seenPhoneNumbers.add(row.phoneNumber);
        const nameKey = normalizeCustomerNameKey(row);
        const sameNameRows = seenCustomersByName.get(nameKey) ?? [];
        const duplicateInSpreadsheet = sameNameRows.some((existing) =>
            !row.phoneNumber
            || !existing.phoneNumber
            || row.phoneNumber === existing.phoneNumber);
        if (duplicateInSpreadsheet) {
            skippedDetails.push({
                rowNumber: row.rowNumber,
                reason: "A customer with the same name and phone number (or the same name when no phone number is available) appears more than once in the spreadsheet.",
            });
            continue;
        }
        sameNameRows.push(row);
        seenCustomersByName.set(nameKey, sameNameRows);
        candidateRows.push(row);
    }

    try {
        const phoneNumbers = candidateRows
            .map((row) => row.phoneNumber)
            .filter(Boolean);
        const nameMatchers = candidateRows.map((row) => {
            const tokens = [
                ...row.firstName.normalize("NFKC").trim().split(/\s+/),
                ...row.lastName.normalize("NFKC").trim().split(/\s+/),
            ].filter(Boolean);
            return {
                AND: tokens.map((token) => ({
                    OR: [
                        { firstName: { contains: token, mode: "insensitive" } },
                        { middleName: { contains: token, mode: "insensitive" } },
                        { lastName: { contains: token, mode: "insensitive" } },
                    ],
                })),
            };
        });
        const existingUsers = [];
        for (let index = 0; index < nameMatchers.length; index += 100) {
            existingUsers.push(...await prismaClient.user.findMany({
                where: { OR: nameMatchers.slice(index, index + 100) },
                select: {
                    firstName: true,
                    middleName: true,
                    lastName: true,
                    phoneNumber: true,
                },
            }));
        }
        const existingPhones = phoneNumbers.length > 0
            ? await prismaClient.user.findMany({
                where: { phoneNumber: { in: phoneNumbers } },
                select: { phoneNumber: true },
            })
            : [];
        const existingPhoneNumbers = new Set(existingPhones.map((user) => user.phoneNumber));
        const existingCustomersByName = new Map();
        for (const user of existingUsers) {
            const nameKey = normalizeCustomerNameKey(user);
            const customers = existingCustomersByName.get(nameKey) ?? [];
            customers.push(user);
            existingCustomersByName.set(nameKey, customers);
        }

        const createRows = [];
        for (const row of candidateRows) {
            if (row.phoneNumber && existingPhoneNumbers.has(row.phoneNumber)) {
                skippedDetails.push({
                    rowNumber: row.rowNumber,
                    reason: "A customer with this phone number already exists.",
                });
                continue;
            }
            const nameKey = normalizeCustomerNameKey(row);
            const matchingName = existingCustomersByName.get(nameKey) ?? [];
            const duplicateByName = matchingName.some((user) =>
                !row.phoneNumber
                || !user.phoneNumber
                || user.phoneNumber === row.phoneNumber);
            if (duplicateByName) {
                skippedDetails.push({
                    rowNumber: row.rowNumber,
                    reason: row.phoneNumber
                        ? "A customer with this name and phone number already exists."
                        : "A customer with this name already exists and the imported row has no valid phone number.",
                });
                continue;
            }
            createRows.push({
                accountNumber: generateAccountNumber(row.location),
                firstName: row.firstName,
                middleName: row.middleName,
                lastName: row.lastName,
                phoneNumber: row.phoneNumber,
                passwordHash: null,
                role: "CONSUMER",
                location: row.location,
            });
        }

        const result = createRows.length > 0
            ? await prismaClient.user.createMany({ data: createRows, skipDuplicates: true })
            : { count: 0 };
        const databaseConflictCount = createRows.length - result.count;
        const recordsSkipped = rows.length - result.count;

        return res.status(200).json({
            message: "Customer import completed.",
            recordsProcessed: rows.length,
            recordsImported: result.count,
            recordsSkipped,
            recordsWithMissingOrInvalidPhone: phoneWarnings.length,
            phoneWarnings,
            skippedDetails,
            databaseConflictCount,
        });
    } catch (error) {
        console.error("Customer import database operation failed:", error);
        return res.status(500).json({ error: "Customer import failed while saving records." });
    }
    };
}

export const importCustomers = createImportCustomersHandler();
