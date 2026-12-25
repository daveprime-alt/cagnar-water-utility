import dotenv from "dotenv";
import { startSmsWorker } from "../src/services/smsWorkerRunner.js";

dotenv.config();

const worker = startSmsWorker();

async function shutdown() {
    try {
        await worker.stop();
    } catch (error) {
        console.error("SMS worker shutdown failed.", error);
        process.exitCode = 1;
    }
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
