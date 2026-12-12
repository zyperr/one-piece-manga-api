import { sha256Hex } from "../utils/authCrypto.js";
import { httpError } from "../utils/httpError.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { SESSION_COOKIE, sessionCookieOptions } from "../utils/authCookies.js";

// Reads the session cookie and leaves req.user (and req.sessionIdHash) when it belongs to a valid session.
// An unknown or expired cookie is removed and the request goes on as anonymous.
export function loadSession({ sessionsRepository, cookieSecure }) {
    return asyncHandler(async (req, res, next) => {
        const sessionId = req.cookies?.[SESSION_COOKIE];
        // cookie-parser turns "j:{...}" cookies into objects: only accept plain, bounded strings
        if (typeof sessionId !== "string" || !sessionId || sessionId.length > 200) {
            if (sessionId !== undefined) res.clearCookie(SESSION_COOKIE, sessionCookieOptions(cookieSecure));
            return next();
        }
        const idHash = sha256Hex(sessionId);
        const session = await sessionsRepository.findValid(idHash);
        if (!session) {
            res.clearCookie(SESSION_COOKIE, sessionCookieOptions(cookieSecure));
            return next();
        }
        req.user = session.user;
        req.sessionIdHash = idHash;
        next();
    });
}

export function requireUser(req, res, next) {
    if (!req.user) return next(httpError(401, "Authentication required"));
    next();
}
