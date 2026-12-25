import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { acquireAdvisoryTransactionLock } from "../src/utils/advisoryLock.js";

test("real PostgreSQL concurrency constraints for payment ledger", { skip: !process.env.TEST_POSTGRES_URL }, async () => {
    const prisma = new PrismaClient({
        datasources: {
            db: { url: process.env.TEST_POSTGRES_URL },
        },
    });

    try {
        await prisma.$executeRawUnsafe(`
            CREATE TEMP TABLE IF NOT EXISTS payment_idempotency_test (
                id TEXT PRIMARY KEY,
                idempotency_key TEXT NOT NULL UNIQUE,
                active_receipt TEXT UNIQUE
            )
        `);
        await prisma.$executeRawUnsafe(`
            TRUNCATE TABLE payment_idempotency_test
        `);

        const first = prisma.$executeRawUnsafe(
            `INSERT INTO payment_idempotency_test (id, idempotency_key, active_receipt)
             VALUES ('1', 'concurrent-payment-key', 'RECEIPT1')`,
        );
        const second = prisma.$executeRawUnsafe(
            `INSERT INTO payment_idempotency_test (id, idempotency_key, active_receipt)
             VALUES ('2', 'concurrent-payment-key', 'RECEIPT1')`,
        );
        const results = await Promise.allSettled([first, second]);
        assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
        assert.equal(results.filter((result) => result.status === "rejected").length, 1);
    } finally {
        await prisma.$disconnect();
    }
});

test("Prisma can acquire transaction advisory locks without decoding PostgreSQL void", {
    skip: !process.env.TEST_POSTGRES_URL,
}, async () => {
    const prisma = new PrismaClient({
        datasources: {
            db: { url: process.env.TEST_POSTGRES_URL },
        },
    });

    try {
        const result = await prisma.$transaction(async (tx) => {
            await acquireAdvisoryTransactionLock(
                tx,
                "water-billing-advisory-lock-test",
                randomUUID(),
            );
            return "locked";
        });
        assert.equal(result, "locked");
    } finally {
        await prisma.$disconnect();
    }
});
