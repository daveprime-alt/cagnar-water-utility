import assert from "node:assert/strict";
import test from "node:test";
import { startSmsWorker } from "../src/services/smsWorkerRunner.js";

test("an SMS worker iteration failure is logged and shutdown disconnects its database", async () => {
    const errors = [];
    let disconnected = false;
    const runner = startSmsWorker({
        prisma: {
            async $disconnect() {
                disconnected = true;
            },
        },
        configuration: { SMS_ENABLED: "false" },
        logger: {
            info() {},
            warn() {},
            error(...args) {
                errors.push(args);
            },
        },
        workerFactory: () => ({
            async enqueueOverdueReminders() {
                throw new Error("Database unavailable");
            },
            async recoverExpiredClaims() {},
            async redactExpiredDetails() {},
            async refreshCampaignStatuses() {},
            async sendOne() {
                return false;
            },
        }),
    });

    await new Promise(setImmediate);
    await runner.stop();

    assert.equal(errors[0][0], "SMS worker iteration failed.");
    assert.equal(disconnected, true);
});
