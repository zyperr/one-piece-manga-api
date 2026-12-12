import { httpError } from "../utils/httpError.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { hashApiKey, isWellFormedApiKey } from "../utils/apiKeys.js";

const TOUCH_AFTER_MS = 5 * 60 * 1000;

// Identifies who sends the request in /api/v1 from the x-api-key header (never from the URL).
// No header: anonymous (req.auth = null). A header that is not a valid, active key is always 401: it never
// goes on as anonymous. All 401 share one message, so it does not say whether the key exists or was revoked.
export function apiKeyAuth({ apiKeysRepository, pepper, now = () => new Date(), logger = console }) {
    return asyncHandler(async (req, res, next) => {
        if (req.query.api_key !== undefined || req.query.apiKey !== undefined) {
            throw httpError(400, "Send the API key in the x-api-key header, not in the URL");
        }
        const key = req.get("x-api-key");
        if (key === undefined) {
            req.auth = null;
            return next();
        }
        if (!apiKeysRepository || !pepper) throw httpError(503, "API keys are not available");
        if (!isWellFormedApiKey(key)) throw httpError(401, "Invalid API key");

        const found = await apiKeysRepository.findActiveByHash(hashApiKey(key, pepper));
        if (!found) throw httpError(401, "Invalid API key");

        req.auth = { keyId: found.keyId, userId: found.userId, role: found.role };
        // last use is only a hint: refreshed at most every 5 minutes and never awaited
        const current = now();
        if (!found.lastUsedAt || current - found.lastUsedAt > TOUCH_AFTER_MS) {
            apiKeysRepository.touchLastUsed(found.keyId, current).catch(() => logger.warn("Could not update the last use of an API key"));
        }
        next();
    });
}

// Write endpoints: an admin key is needed. Runs before the body is parsed or uploaded.
export function requireAdmin(req, res, next) {
    if (!req.auth) return next(httpError(401, "API key required"));
    if (req.auth.role !== "admin") return next(httpError(403, "Admin API key required"));
    next();
}
