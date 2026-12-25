import cors from "cors";
import { rateLimit } from "express-rate-limit";
import { xFrameOptions } from "helmet";
import { timingSafeEqual } from "node:crypto";

const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;

export function isMpesaEnabled(configuration = process.env) {
    return configuration.MPESA_ENABLED === "true";
}

function isAllowedOrigin(origin) {
    const configuredOrigins = process.env.CORS_ORIGINS
        ?? (process.env.NODE_ENV === "production"
            ? ""
            : "http://localhost:5173,http://");
    const allowedOrigins = new Set(
        configuredOrigins.split(",").map((value) => value.trim()).filter(Boolean),
    );
    return allowedOrigins.has(origin);
}

// src/middleware/security.js

export function corsMiddleware(req, res, next) {
    const origin = req.headers.origin;

    if (!origin) {
        return next();
    }

    // Browsers send Origin on same-origin form submissions and fetches too.
    const isSameOrigin = origin === `${req.protocol}://${req.host}`;

    if (isSameOrigin || isAllowedOrigin(origin)) {
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Access-Control-Allow-Methods", "GET,HEAD,PUT,PATCH,POST,DELETE");
        res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization");
        res.setHeader("Access-Control-Allow-Credentials", "true");

        if (req.method === "OPTIONS") {
            return res.sendStatus(204);
        }

        return next(); 
    }

    return res.status(403).json({ error: "CORS policy: Origin not allowed." });
}

export function mpesaCallbackAuthentication(req, res, next) {
    if (!isMpesaEnabled()) {
        return res.status(503).json({ error: "M-Pesa integration is disabled." });
    }
    const configuredSecret = process.env.MPESA_CALLBACK_SECRET;
    if (!configuredSecret) {
        return res.status(503).json({
            error: "M-Pesa callback authentication is not configured.",
        });
    }

    const suppliedSecret =
        req.headers["x-mpesa-callback-secret"]
        ?? req.headers.authorization?.replace(/^Bearer\s+/i, "")
        ?? req.query?.callback_token;

    const supplied = Buffer.from(String(suppliedSecret ?? ""));
    const configured = Buffer.from(configuredSecret);
    if (
        supplied.length !== configured.length
        || !timingSafeEqual(supplied, configured)
    ) {
        return res.status(401).json({ error: "Unauthorized M-Pesa callback." });
    }
    return next();
}


export const apiRateLimiter = rateLimit({
    windowMs: RATE_LIMIT_WINDOW_MS,
    limit: 100,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many requests. Please try again later." },
    skip: (req) => req.path === "/v1/payments/server-callback",
});

export const mpesaCallbackRateLimiter = rateLimit({
    windowMs: RATE_LIMIT_WINDOW_MS,
    limit: 300,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many payment callbacks. Please try again later." },
});

export const loginRateLimiter = rateLimit({
    windowMs: RATE_LIMIT_WINDOW_MS,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many login attempts. Please try again later." },
});
