import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";
const services = [
    {
        name: "backend",
        cwd: fileURLToPath(new URL("../water-billing-backend", import.meta.url)),
    },
    {
        name: "frontend",
        cwd: fileURLToPath(new URL("../water-billing-frontend", import.meta.url)),
    },
];

let shuttingDown = false;
let exitCode = 0;
let forceStopTimer;
const children = [];

function signalChild(child, signal) {
    if (child.exitCode !== null || child.signalCode !== null || !child.pid) return;

    try {
        if (process.platform === "win32") {
            child.kill(signal);
        } else {
            process.kill(-child.pid, signal);
        }
    } catch (error) {
        if (error.code !== "ESRCH") throw error;
    }
}

function shutdown(code, signal = "SIGTERM") {
    if (shuttingDown) return;

    shuttingDown = true;
    exitCode = code;
    for (const child of children) signalChild(child, signal);
    forceStopTimer = setTimeout(() => {
        for (const child of children) signalChild(child, "SIGKILL");
    }, 5000);
    forceStopTimer.unref();
}

for (const service of services) {
    const child = spawn(npmCommand, ["run", "dev"], {
        cwd: service.cwd,
        detached: process.platform !== "win32",
        stdio: "inherit",
    });
    children.push(child);

    child.on("error", (error) => {
        console.error(`Could not start ${service.name}:`, error);
        shutdown(1);
    });

    child.on("exit", (code, signal) => {
        if (!shuttingDown) shutdown(code ?? (signal ? 1 : 0));
        if (children.every((process) => process.exitCode !== null || process.signalCode !== null)) {
            clearTimeout(forceStopTimer);
        }
    });
}

process.once("SIGINT", () => shutdown(130, "SIGINT"));
process.once("SIGTERM", () => shutdown(143, "SIGTERM"));
