import express from "express";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
    apiRateLimiter,
    corsMiddleware,
    mpesaCallbackRateLimiter,
} from "./middleware/security.js";
import morgan from "morgan";
import admin from "./routes/adminRoutes.js";
import userRoutes from "./routes/userRoutes.js";
import readingRoutes from "./routes/readingRoutes.js";
import invoiceRoutes from "./routes/invoiceRoutes.js";
import mpesaRoutes from "./routes/mpesaRoutes.js";
import helmet from "helmet";

const DEFAULT_FRONTEND_DIST = fileURLToPath(
    new URL("../../water-billing-frontend/dist", import.meta.url),
);

export function createApp({ frontendDistPath = DEFAULT_FRONTEND_DIST } = {}) {
    const app = express();

    app.set("trust proxy", process.env.NODE_ENV === "production" ? 1 : false);
    app.use(helmet());
    app.use(morgan("dev"));
    app.use(express.json());
    app.use(express.urlencoded({ extended: true }));

    // Only the API is origin-restricted; the built frontend files are public.
    app.use("/api", corsMiddleware);
    app.use("/api/v1/payments", mpesaCallbackRateLimiter);
    app.use("/api", apiRateLimiter);
    app.use("/api/admin", admin);
    app.use("/api/users", userRoutes);
    app.use("/api/readings", readingRoutes);
    app.use("/api/invoices", invoiceRoutes);
    app.use("/api/v1/payments", mpesaRoutes);

    app.get("/health", (_req, res) => {
        return res.status(200).json({
            status: "healthy",
            timestamp: new Date().toISOString(),
            usersScope: "Under 500 active connections",
        });
    });

    app.use(express.static(frontendDistPath, { index: false }));

    app.use("/api", (_req, res) => {
        return res.status(404).json({
            error: "Target API endpoint resource matches no active server components.",
        });
    });

    const indexFile = resolve(frontendDistPath, "index.html");
    app.use((req, res, next) => {
        if (req.method !== "GET" && req.method !== "HEAD") {
            return res.sendStatus(404);
        }
        return res.sendFile(indexFile, (error) => {
            if (error) next(error);
        });
    });

    return app;
}
