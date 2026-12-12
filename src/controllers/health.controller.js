// Runs `healthCheck` with a time limit. Only the status goes to the client: the error stays in the server log.
// The result (ok or failed) is kept `cacheMs`: many requests reach the database at most once per period,
// and requests that arrive while a check is running share it.
export function createHealthController({ healthCheck, database, timeoutMs, cacheMs = 0, now = () => Date.now(), rateLimitMode = () => "memory" }) {
    let cached = null; // { ok, at }
    let running = null;

    async function runCheck() {
        let timer;
        const timeout = new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error(`health check timed out after ${timeoutMs} ms`)), timeoutMs);
        });
        try {
            await Promise.race([healthCheck(), timeout]);
            return { ok: true, at: now() };
        } catch (err) {
            console.error("Health check failed:", err);
            return { ok: false, at: now() };
        } finally {
            clearTimeout(timer);
        }
    }

    async function currentResult() {
        if (cached && now() - cached.at < cacheMs) return cached;
        if (!running) {
            running = runCheck().then((result) => {
                cached = result;
                return result;
            }).finally(() => {
                running = null;
            });
        }
        return running;
    }

    return {
        async check(req, res) {
            const { ok } = await currentResult();
            if (!ok) return res.status(503).json({ status: "error", database });
            res.json({ status: "ok", database, rateLimit: rateLimitMode(), uptime: Math.floor(process.uptime()), version: "v1" });
        },
    };
}
