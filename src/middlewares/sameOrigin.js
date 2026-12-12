import { httpError } from "../utils/httpError.js";

const CHANGING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

// Origin of the Referer header, or undefined when it is missing or not a URL
function refererOrigin(referer) {
    if (!referer) return undefined;
    try {
        return new URL(referer).origin;
    } catch {
        return undefined;
    }
}

// CSRF defence for requests that change state with the session cookie: the Origin header (or, when the browser
// does not send it, the origin of the Referer) must be exactly the app's own origin. Both missing -> rejected.
export function requireSameOrigin(appOrigin) {
    return (req, res, next) => {
        if (!CHANGING_METHODS.has(req.method)) return next();
        const origin = req.get("origin") || refererOrigin(req.get("referer"));
        if (!origin || origin !== appOrigin) return next(httpError(403, "Cross-site request rejected"));
        next();
    };
}
