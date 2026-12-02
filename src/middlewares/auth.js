import { createHash, timingSafeEqual } from "crypto";
import { httpError } from "../utils/httpError.js";

const digest = (value) => createHash("sha256").update(value).digest();

// Protects the write endpoints with a secret sent in the x-api-key header.
// If no key is configured the endpoints stay closed (fail closed) instead of open.
export function requireApiKey(apiKey) {
    const expected = apiKey ? digest(apiKey) : null;
    return (req, res, next) => {
        if (!expected) {
            return next(httpError(503, "Write endpoints are disabled: API_KEY is not configured"));
        }
        const provided = req.get("x-api-key");
        // compare fixed-length digests in constant time
        if (!provided || !timingSafeEqual(digest(provided), expected)) {
            return next(httpError(401, "Missing or invalid API key"));
        }
        next();
    };
}
