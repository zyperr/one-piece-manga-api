import { httpError } from "../utils/httpError.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { ipBucket } from "../rateLimit/ipBucket.js";

// Limits requests by the name `nameFor(req)` (e.g. `ip:1.2.3.4`, `key:<keyId>`): never the key itself or its hash.
// Every limited answer carries RateLimit-Limit / -Remaining / -Reset; past the limit it is 429 with Retry-After.
// `skip(req)` leaves a request out of this layer.
export function rateLimit({ store, limit, windowMs, nameFor, skip }) {
    return asyncHandler(async (req, res, next) => {
        if (skip?.(req)) return next();
        const result = await store.hit(nameFor(req), limit, windowMs);
        res.set({
            "RateLimit-Limit": String(result.limit),
            "RateLimit-Remaining": String(result.remaining),
            "RateLimit-Reset": String(result.resetSeconds),
        });
        if (result.allowed) return next();
        res.set({ "Retry-After": String(result.resetSeconds), "Cache-Control": "no-store" });
        next(httpError(429, "Too many requests"));
    });
}

// Client address as Express sees it (it follows `trust proxy`), grouped by ipBucket (IPv6 by /64); "unknown" only if the socket is already gone
export const clientIp = (req) => ipBucket(req.ip || "unknown");
