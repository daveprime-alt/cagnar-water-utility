import assert from "node:assert/strict";
import test from "node:test";
import { acquireAdvisoryTransactionLock } from "../src/utils/advisoryLock.js";

test("advisory transaction lock query returns a Prisma-decodable scalar", async () => {
    let query;
    const tx = {
        async $queryRaw(strings, ...values) {
            query = { sql: strings.join("?"), values };
            return [{ "?": 1 }];
        },
    };

    await acquireAdvisoryTransactionLock(tx, "reading-sequence", "consumer-1");

    assert.match(query.sql, /WITH acquired AS/);
    assert.match(query.sql, /pg_advisory_xact_lock\(hashtext\(\?\), hashtext\(\?\)\)/);
    assert.match(query.sql, /SELECT 1 FROM acquired/);
    assert.deepEqual(query.values, ["reading-sequence", "consumer-1"]);
});
