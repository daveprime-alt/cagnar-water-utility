import { PrismaClient } from "@prisma/client";
import { createAfricaTalkingSmsProvider } from "./africasTalkingSms.js";
import { createSmsWorker } from "./smsWorker.js";

export function startSmsWorker({
    prisma,
    configuration = process.env,
    logger = console,
    workerFactory = createSmsWorker,
    providerFactory = createAfricaTalkingSmsProvider,
} = {}) {
    const enabled = configuration.SMS_ENABLED === "true";
    const pollIntervalMs = Number.parseInt(configuration.SMS_POLL_INTERVAL_MS || "5000", 10);
    const sendIntervalMs = Number.parseInt(configuration.SMS_SEND_INTERVAL_MS || "1000", 10);

    if (!Number.isInteger(pollIntervalMs) || pollIntervalMs < 500 || pollIntervalMs > 60_000) {
        throw new Error("SMS_POLL_INTERVAL_MS must be between 500 and 60000.");
    }
    if (!Number.isInteger(sendIntervalMs) || sendIntervalMs < 1000 || sendIntervalMs > 60_000) {
        throw new Error("SMS_SEND_INTERVAL_MS must be between 1000 and 60000.");
    }

    const provider = enabled ? providerFactory(configuration) : null;
    const workerPrisma = prisma ?? new PrismaClient();
    let worker;
    try {
        worker = workerFactory({
            prisma: workerPrisma,
            provider,
            configuration,
        });
    } catch (error) {
        if (!prisma) {
            workerPrisma.$disconnect().catch((disconnectError) => {
                logger.error("SMS worker database cleanup failed.", disconnectError);
            });
        }
        throw error;
    }

    let stopping = false;
    let lastReminderScanAt = 0;
    let lastMaintenanceAt = 0;
    let wakeSleep = null;
    let stopPromise = null;

    function sleep(milliseconds) {
        return new Promise((resolveSleep) => {
            const timer = setTimeout(() => {
                wakeSleep = null;
                resolveSleep();
            }, milliseconds);
            wakeSleep = () => {
                clearTimeout(timer);
                wakeSleep = null;
                resolveSleep();
            };
        });
    }

    async function run() {
        logger.info(`SMS worker started. Sending is ${enabled ? "enabled" : "disabled"}.`);
        if (enabled && !configuration.CUSTOMER_PORTAL_URL) {
            logger.warn("Bill, reminder, and announcement SMS will remain queued until CUSTOMER_PORTAL_URL is configured.");
        }

        while (!stopping) {
            try {
                const currentTime = Date.now();
                if (currentTime - lastReminderScanAt >= 60_000) {
                    const queued = await worker.enqueueOverdueReminders();
                    lastReminderScanAt = currentTime;
                    if (queued > 0) logger.info("Queued overdue SMS reminders.", { count: queued });
                }
                if (currentTime - lastMaintenanceAt >= 60_000) {
                    await worker.recoverExpiredClaims();
                    await worker.redactExpiredDetails();
                    await worker.refreshCampaignStatuses();
                    lastMaintenanceAt = currentTime;
                }
                if (enabled && await worker.sendOne()) {
                    await sleep(sendIntervalMs);
                    continue;
                }
            } catch (error) {
                logger.error("SMS worker iteration failed.", error);
            }
            await sleep(pollIntervalMs);
        }
    }

    const runPromise = run().catch((error) => {
        logger.error("SMS worker stopped unexpectedly.", error);
    });

    return {
        stop() {
            if (!stopPromise) {
                stopping = true;
                wakeSleep?.();
                stopPromise = runPromise.then(() => workerPrisma.$disconnect());
            }
            return stopPromise;
        },
    };
}
