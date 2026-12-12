// Defaults of the rate limiter (also used by env.js, so the numbers live in one place)
export const RATE_LIMIT_DEFAULTS = {
    windowSeconds: 60,
    anonymous: 30, // identity layer, no key: per IP
    apiKey: 120, // identity layer, with key: per key
    ip: 300, // in-memory shield, every route: per IP
    auth: 10, // /auth/*: per IP
    redisTimeoutMs: 100,
    healthCacheSeconds: 5,
};

// Sliding window counter: the previous window weighs less as the current one advances.
// The Lua script of redisStore uses the same formula.
export function estimateSliding({ previous, current, elapsedMs, windowMs }) {
    return (previous * (windowMs - elapsedMs)) / windowMs + current;
}

// Index of the fixed window that contains `nowMs`, and how far into it we are
export function windowPosition(nowMs, windowMs) {
    const index = Math.floor(nowMs / windowMs);
    return { index, elapsedMs: nowMs - index * windowMs };
}

// Whole seconds (>= 1) until the current window ends
export function secondsToWindowEnd(elapsedMs, windowMs) {
    return Math.max(1, Math.ceil((windowMs - elapsedMs) / 1000));
}
