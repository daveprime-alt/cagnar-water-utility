import assert from "node:assert/strict";
import test from "node:test";
import ExcelJS from "exceljs";
import { createImportCustomersHandler } from "../src/controllers/customerImportController.js";
import { normalizeCustomerNameKey } from "../src/utils/customerImport.js";

async function makeWorkbook(customers) {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Customers");
    sheet.addRows([
        ["First Name", "Middle Name", "Last Name", "Phone Number", "Location"],
        ...customers.map((customer) => [
            customer.firstName,
            customer.middleName ?? "",
            customer.lastName,
            customer.phoneNumber ?? "",
            customer.location ?? "",
        ]),
    ]);
    return workbook.xlsx.writeBuffer();
}

async function makeBillingWorkbook(rows) {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Billing");
    sheet.addRows([
        [
            "Customer Name",
            "PREV METER READING",
            "CURRENT METER READING",
            "LAST BALANCES",
            "LAST RECEIVABLE",
            "BILL",
        ],
        ...rows.map((row) => [
            row.name,
            row.previousReading,
            row.currentReading,
            row.previousBalance,
            row.totalReceivable,
            row.bill,
        ]),
    ]);
    return workbook.xlsx.writeBuffer();
}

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

function createPrisma(initialUsers = []) {
    const users = structuredClone(initialUsers);
    return {
        users,
        user: {
            async findMany({ where }) {
                if (where.OR) {
                    return users.filter((user) => where.OR.some((matcher) =>
                        matcher.AND.every(({ OR }) => OR.some((fieldMatcher) => {
                            const [field, condition] = Object.entries(fieldMatcher)[0];
                            return String(user[field] ?? "")
                                .toLocaleLowerCase("en")
                                .includes(condition.contains.toLocaleLowerCase("en"));
                        }))));
                }
                const phoneNumbers = where.phoneNumber.in;
                return users
                    .filter((user) => phoneNumbers.includes(user.phoneNumber))
                    .map(({ phoneNumber }) => ({ phoneNumber }));
            },
            async createMany({ data }) {
                users.push(...structuredClone(data));
                return { count: data.length };
            },
        },
    };
}

async function importWorkbook(handler, workbook) {
    const res = response();
    await handler({
        file: { buffer: workbook },
        user: { id: "admin-1", role: "ADMIN" },
    }, res);
    return res;
}

function createBillingPrisma(customer, existingReading = null) {
    const written = { reading: null, invoice: null };
    const tx = {
        async $queryRaw() {},
        user: {
            async findMany() {
                return customer ? [customer] : [];
            },
            async findUnique() {
                return null;
            },
            async create({ data }) {
                return { id: "new-customer", ...data };
            },
        },
        meterReading: {
            async findFirst() {
                return existingReading;
            },
            async findMany() {
                return [];
            },
            async create({ data }) {
                written.reading = data;
                return { id: "reading-1", ...data };
            },
        },
        invoice: {
            async create({ data }) {
                written.invoice = data;
                return { id: "invoice-1", ...data };
            },
        },
    };
    return {
        written,
        async $transaction(callback) {
            return callback(tx);
        },
    };
}

test("reimporting a spreadsheet skips matching phone/name and name-only customers", async () => {
    const prisma = createPrisma();
    const handler = createImportCustomersHandler(prisma);
    const workbook = await makeWorkbook([
        {
            firstName: "Amina",
            middleName: "Wanjiku",
            lastName: "Njoroge",
            phoneNumber: "0712345678",
        },
        {
            firstName: "Brian",
            lastName: "Otieno",
        },
    ]);

    const firstImport = await importWorkbook(handler, workbook);
    const secondImport = await importWorkbook(handler, workbook);

    assert.equal(firstImport.statusCode, 200);
    assert.equal(firstImport.body.recordsImported, 2);
    assert.equal(secondImport.statusCode, 200);
    assert.equal(secondImport.body.recordsImported, 0);
    assert.equal(secondImport.body.recordsSkipped, 2);
    assert.equal(prisma.users.length, 2);
});

test("name matching is case-insensitive and ignores repeated whitespace", async () => {
    const prisma = createPrisma([{
        firstName: "  Amina",
        middleName: null,
        lastName: "Wanjiku  ",
        phoneNumber: null,
    }]);
    const handler = createImportCustomersHandler(prisma);
    const workbook = await makeWorkbook([{
        firstName: " amina ",
        lastName: "  WANJIKU ",
    }]);

    const result = await importWorkbook(handler, workbook);

    assert.equal(result.body.recordsImported, 0);
    assert.equal(result.body.recordsSkipped, 1);
    assert.match(result.body.skippedDetails[0].reason, /name already exists/i);
});

test("a present phone number matches by both name and normalized phone", async () => {
    const prisma = createPrisma([{
        firstName: "Amina",
        middleName: null,
        lastName: "Wanjiku",
        phoneNumber: "254712345678",
    }]);
    const handler = createImportCustomersHandler(prisma);
    const duplicate = await importWorkbook(handler, await makeWorkbook([{
        firstName: "AMINA",
        lastName: "WANJIKU",
        phoneNumber: "+254 712 345 678",
    }]));
    const differentNumber = await importWorkbook(handler, await makeWorkbook([{
        firstName: "AMINA",
        lastName: "WANJIKU",
        phoneNumber: "0722345678",
    }]));

    assert.equal(duplicate.body.recordsImported, 0);
    assert.equal(differentNumber.body.recordsImported, 1);
});

test("repeated no-phone names in one spreadsheet are imported once", async () => {
    const prisma = createPrisma();
    const handler = createImportCustomersHandler(prisma);
    const workbook = await makeWorkbook([
        { firstName: "Brian", lastName: "Otieno" },
        { firstName: " brian ", lastName: "  OTIENO " },
    ]);

    const result = await importWorkbook(handler, workbook);

    assert.equal(result.body.recordsImported, 1);
    assert.equal(result.body.recordsSkipped, 1);
    assert.equal(prisma.users.length, 1);
});

test("a row without a phone matches the existing customer by name alone", async () => {
    const prisma = createPrisma([{
        firstName: "Amina",
        middleName: null,
        lastName: "Wanjiku",
        phoneNumber: "254712345678",
    }]);
    const handler = createImportCustomersHandler(prisma);

    const result = await importWorkbook(handler, await makeWorkbook([{
        firstName: "Amina",
        lastName: "Wanjiku",
    }]));

    assert.equal(result.body.recordsImported, 0);
    assert.equal(result.body.recordsSkipped, 1);
});

test("phone warnings identify the customer by name instead of spreadsheet row number", async () => {
    const handler = createImportCustomersHandler(createPrisma());
    const result = await importWorkbook(handler, await makeWorkbook([
        {
            firstName: "Amina",
            middleName: "Wanjiku",
            lastName: "Njoroge",
        },
    ]));

    assert.deepEqual(result.body.phoneWarnings, [{
        name: "Amina Wanjiku Njoroge",
        reason: "Phone number is missing; customer will be imported without a phone number.",
    }]);
    assert.doesNotMatch(JSON.stringify(result.body.phoneWarnings), /rowNumber|row 1/i);
});

test("a name with a different phone remains a distinct match key", async () => {
    const prisma = createPrisma([{
        firstName: "Amina",
        middleName: null,
        lastName: "Wanjiku",
        phoneNumber: "254712345678",
    }]);
    const handler = createImportCustomersHandler(prisma);

    const result = await importWorkbook(handler, await makeWorkbook([{
        firstName: "Amina",
        lastName: "Wanjiku",
        phoneNumber: "0722345678",
    }]));

    assert.equal(result.body.recordsImported, 1);
});

test("billing workbook creates a reading and invoice from imported values", async () => {
    const customer = {
        id: "consumer-1",
        firstName: "Amina",
        middleName: "Wanjiku",
        lastName: "Njoroge",
        phoneNumber: null,
        role: "CONSUMER",
    };
    const prisma = createBillingPrisma(customer);
    const handler = createImportCustomersHandler(prisma);

    const result = await importWorkbook(handler, await makeBillingWorkbook([{
        name: "Amina Wanjiku Njoroge",
        previousReading: 20,
        currentReading: 30,
        previousBalance: 1000,
        totalReceivable: 1110,
        bill: 116,
    }]));

    assert.equal(result.statusCode, 200);
    assert.equal(result.body.readingsImported, 1);
    assert.equal(result.body.invoicesCreated, 1);
    assert.equal(prisma.written.reading.previousReading, 20);
    assert.equal(prisma.written.reading.currentReading, 30);
    assert.equal(prisma.written.reading.unitsConsumed, 10);
    assert.equal(prisma.written.reading.readerId, "admin-1");
    assert.equal(prisma.written.invoice.currentBillCents, 11600);
    assert.equal(prisma.written.invoice.openingReceivableCents, 100000);
    assert.equal(prisma.written.invoice.closingReceivableCents, 111000);
    assert.equal(prisma.written.invoice.unitRateCents, null);
    assert.equal(result.body.balanceMismatches.length, 1);
    assert.equal(result.body.balanceMismatches[0].calculatedKsh, 1116);
});

test("billing workbook skips a customer with a reading already logged this month", async () => {
    const prisma = createBillingPrisma({
        id: "consumer-1",
        firstName: "Amina",
        middleName: "Wanjiku",
        lastName: "Njoroge",
        phoneNumber: null,
        role: "CONSUMER",
    }, { id: "already-read" });

    const result = await importWorkbook(
        createImportCustomersHandler(prisma),
        await makeBillingWorkbook([{
            name: "Amina Wanjiku Njoroge",
            previousReading: 20,
            currentReading: 30,
            previousBalance: 1000,
            totalReceivable: 1116,
            bill: 116,
        }]),
    );

    assert.equal(result.body.readingsImported, 0);
    assert.match(result.body.skippedDetails[0].reason, /already exists/i);
});

test("billing workbook creates a missing customer before importing its reading and invoice", async () => {
    const prisma = createBillingPrisma(null);
    const result = await importWorkbook(
        createImportCustomersHandler(prisma),
        await makeBillingWorkbook([{
            name: "New Customer",
            previousReading: 0,
            currentReading: 10,
            previousBalance: 0,
            totalReceivable: 116,
            bill: 116,
        }]),
    );

    assert.equal(result.body.recordsImported, 1);
    assert.equal(result.body.readingsImported, 1);
    assert.equal(result.body.invoicesCreated, 1);
});
