const WARN_EVERY_MS = 60_000;
const CIRCUIT_OPEN_MS = 10_000;

// Uses `primary` (Redis); if it fails or is late, `fallback` (memory) answers that request, so the API keeps working.
// Without `primary` (no REDIS_URL) it is always `fallback`. mode() tells which one is in use right now: "redis" only if the
// Redis client is connected (`isPrimaryReady`) and the last try did not fail; it does not depend on which one answered last.
// Circuit breaker: after a failure Redis is not tried for `circuitOpenMs`, so a slow Redis does not add its time limit to
// every request; then one request tries it again (the rest keep using memory until that try answers).
export function createFallbackStore({ primary, fallback, isPrimaryReady = () => true, now = () => Date.now(), logger = console, circuitOpenMs = CIRCUIT_OPEN_MS }) {
    let tripped = false;
    let openUntil = 0;
    let lastWarnAt = -Infinity;

    // fixed message, at most once a minute: the error itself is not logged (it could carry the Redis URL)
    function warn() {
        const nowMs = now();
        if (nowMs - lastWarnAt < WARN_EVERY_MS) return;
        lastWarnAt = nowMs;
        logger.warn("Rate limit: Redis is not answering, using the in-memory fallback");
    }

    return {
        async hit(name, limit, windowMs) {
            if (!primary) return fallback.hit(name, limit, windowMs);
            if (now() < openUntil) return fallback.hit(name, limit, windowMs);
            if (tripped) openUntil = now() + circuitOpenMs; // the single try: concurrent requests see the circuit still open
            try {
                const result = await primary.hit(name, limit, windowMs);
                tripped = false;
                openUntil = 0;
                return result;
            } catch {
                tripped = true;
                openUntil = now() + circuitOpenMs;
                warn();
                return fallback.hit(name, limit, windowMs);
            }
        },
        // `tripped` stays true from a failure until Redis answers again, also after the pause of the circuit ends
        mode: () => (primary && isPrimaryReady() && !tripped ? "redis" : "memory"),
    };
}
