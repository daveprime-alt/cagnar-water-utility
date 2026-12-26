import ExcelJS from "exceljs";
import { normalizePhoneNumber } from "./phoneSanitizer.js";

export const MAX_CUSTOMER_IMPORT_ROWS = 5000;

export class CustomerImportInputError extends Error {}

const normalizeHeader = (header) => String(header ?? "")
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const findColumn = (headers, aliases) => headers.findIndex((header) => aliases.includes(header));
const cellText = (value) => value === null || value === undefined ? "" : String(value).trim();
const isBlankRow = (row) => row.every((cell) => cellText(cell) === "");

export function normalizeCustomerNameKey(customer) {
    return [customer.firstName, customer.middleName, customer.lastName]
        .map((part) => String(part ?? "")
            .normalize("NFKC")
            .trim()
            .replace(/\s+/g, " ")
            .toLocaleLowerCase("en"))
        .join(" ");
}

function splitName(value) {
    const parts = cellText(value).split(/\s+/).filter(Boolean);
    if (parts.length === 0) return null;
    if (parts.length === 1) {
        return { firstName: parts[0], middleName: null, lastName: "" };
    }
    return {
        firstName: parts[0],
        middleName: parts.length > 2 ? parts.slice(1, -1).join(" ") : null,
        lastName: parts[parts.length - 1],
    };
}

export async function parseCustomerWorkbook(buffer) {
    let workbook;
    try {
        workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(buffer);
    } catch {
        throw new CustomerImportInputError("The uploaded file could not be read as an Excel workbook.");
    }

    const worksheet = workbook.worksheets[0];
    if (!worksheet) {
        throw new CustomerImportInputError("The workbook does not contain a worksheet.");
    }

    const rows = [];
    worksheet.eachRow({ includeEmpty: true }, (row) => {
        rows.push(row.values.slice(1).map((value) => {
            if (value && typeof value === "object" && "text" in value) return value.text;
            if (value && typeof value === "object" && "result" in value) return value.result ?? "";
            if (value instanceof Date) return value.toISOString();
            return value ?? "";
        }));
    });
    const headerRowIndex = rows.findIndex((row) => !isBlankRow(row));
    if (headerRowIndex < 0) {
        throw new CustomerImportInputError("The worksheet is empty.");
    }
    if (rows.length - headerRowIndex - 1 > MAX_CUSTOMER_IMPORT_ROWS) {
        throw new CustomerImportInputError(
            `The worksheet may contain at most ${MAX_CUSTOMER_IMPORT_ROWS} customer rows.`,
        );
    }

    const headers = rows[headerRowIndex].map(normalizeHeader);
    const fullNameColumn = findColumn(headers, [
        "customer name",
        "customer full name",
        "consumer name",
        "full name",
        "name",
    ]);
    const firstNameColumn = findColumn(headers, ["first name", "firstname", "given name"]);
    const middleNameColumn = findColumn(headers, ["middle name", "middlename"]);
    const lastNameColumn = findColumn(headers, ["last name", "lastname", "surname", "family name"]);
    const phoneColumn = findColumn(headers, [
        "phone number",
        "telephone number",
        "mobile number",
        "contact number",
        "telephone",
        "phone",
        "mobile",
        "contact",
    ]);
    const locationColumn = findColumn(headers, [
        "village",
        "zone",
        "location",
        "estate",
        "area",
    ]);
    const previousReadingColumn = findColumn(headers, [
        "prev meter reading",
        "previous meter reading",
        "previous reading",
        "prev reading",
    ]);
    const currentReadingColumn = findColumn(headers, [
        "current meter reading",
        "current reading",
        "meter reading",
    ]);
    const previousBalanceColumn = findColumn(headers, [
        "last balances",
        "last balance",
        "previous balance",
    ]);
    const totalReceivableColumn = findColumn(headers, [
        "last receivable",
        "total receivable",
        "receivable",
    ]);
    const currentBillColumn = findColumn(headers, [
        "bill",
        "current bill",
        "current month bill",
        "current month invoice",
    ]);
    const readingColumns = [
        previousReadingColumn,
        currentReadingColumn,
        previousBalanceColumn,
        totalReceivableColumn,
        currentBillColumn,
    ];
    const hasReadingColumns = readingColumns.some((column) => column >= 0);

    if (fullNameColumn < 0 && firstNameColumn < 0) {
        throw new CustomerImportInputError(
            "The worksheet must include a customer name column or a first name column.",
        );
    }
    if (hasReadingColumns && readingColumns.some((column) => column < 0)) {
        throw new CustomerImportInputError(
            "A billing workbook must include PREV METER READING, CURRENT METER READING, LAST BALANCES, LAST RECEIVABLE, and BILL columns.",
        );
    }

    const customers = [];
    for (let index = headerRowIndex + 1; index < rows.length; index += 1) {
        const row = rows[index];
        if (isBlankRow(row)) continue;

        let name;
        if (fullNameColumn >= 0 && cellText(row[fullNameColumn]) !== "") {
            name = splitName(row[fullNameColumn]);
        } else if (firstNameColumn >= 0) {
            const firstName = cellText(row[firstNameColumn]);
            const middleName = middleNameColumn >= 0 ? cellText(row[middleNameColumn]) : "";
            const lastName = lastNameColumn >= 0 ? cellText(row[lastNameColumn]) : "";
            name = firstName
                ? { firstName, middleName: middleName || null, lastName }
                : null;
        } else {
            name = null;
        }

        if (!name) {
            customers.push({
                rowNumber: index + 1,
                error: "Customer name is missing.",
                billingImport: hasReadingColumns,
            });
            continue;
        }

        const rawPhone = phoneColumn >= 0 ? row[phoneColumn] : "";
        const phoneText = cellText(rawPhone);
        const phoneNumber = normalizePhoneNumber(rawPhone);
        const location = locationColumn >= 0 ? cellText(row[locationColumn]) : "";

        const customer = {
            rowNumber: index + 1,
            billingImport: hasReadingColumns,
            ...name,
            location: location || null,
            phoneNumber,
            phoneIssue: phoneText && !phoneNumber
                ? "Phone number is invalid; customer will be imported without a phone number."
                : phoneNumber
                    ? null
                    : "Phone number is missing; customer will be imported without a phone number.",
        };
        if (hasReadingColumns) {
            const previousReading = parseWholeNumber(row[previousReadingColumn]);
            const currentReading = parseWholeNumber(row[currentReadingColumn]);
            const previousBalanceCents = parseKshAmount(row[previousBalanceColumn]);
            const totalReceivableCents = parseKshAmount(row[totalReceivableColumn]);
            const currentBillCents = parseKshAmount(row[currentBillColumn]);
            const readingValues = [
                previousReading,
                currentReading,
                previousBalanceCents,
                totalReceivableCents,
                currentBillCents,
            ];
            customer.readingError = readingValues.some((value) => value === null)
                ? "Previous/current readings and LAST BALANCES, LAST RECEIVABLE, and BILL must contain valid non-negative values."
                : null;
            if (!customer.readingError) {
                customer.reading = {
                    previousReading,
                    currentReading,
                    previousBalanceCents,
                    totalReceivableCents,
                    currentBillCents,
                };
            }
        }
        customers.push(customer);
    }

    return customers;
}

function parseWholeNumber(value) {
    if (typeof value !== "number" && typeof value !== "string") return null;
    const text = String(value).trim();
    if (!/^\d+$/.test(text)) return null;
    const number = Number(text);
    return Number.isSafeInteger(number) && number < 100000 ? number : null;
}

function parseKshAmount(value) {
    if (typeof value !== "number" && typeof value !== "string") return null;
    const text = String(value).trim().replace(/^(?:KSh|KES)\s*/i, "").replaceAll(",", "");
    if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return null;
    const [whole, fraction = ""] = text.split(".");
    const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
    return Number.isSafeInteger(cents) && cents <= 2_147_483_647 ? cents : null;
}
