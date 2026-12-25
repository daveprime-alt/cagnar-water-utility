import dotenv from "dotenv";
import { createApp } from "./src/app.js";
import { startSmsWorker } from "./src/services/smsWorkerRunner.js";

dotenv.config();

const PORT = Number(process.env.PORT) || 4000;
const app = createApp();
const server = app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
    try {
        smsWorker = startSmsWorker();
    } catch (error) {
        console.error("SMS worker could not start; the API will continue without it.", error);
    }
});

let smsWorker;
let shutdownPromise;

function shutdown(signal) {
    if (shutdownPromise) return shutdownPromise;

    shutdownPromise = (async () => {
        console.info(`Received ${signal}; stopping HTTP server and SMS worker.`);
        await new Promise((resolveClose, rejectClose) => {
            server.close((error) => {
                if (error) rejectClose(error);
                else resolveClose();
            });
        });
        await smsWorker?.stop();
    })().catch((error) => {
        console.error("Application shutdown failed.", error);
        process.exitCode = 1;
    });

    return shutdownPromise;
}

process.once("SIGINT", () => shutdown("SIGINT"));
process.once("SIGTERM", () => shutdown("SIGTERM"));
