// Runs `healthCheck` with a time limit. Only the status goes to the client: the error stays in the server log.
export function createHealthController({ healthCheck, database, timeoutMs }) {
    return {
        async check(req, res) {
            let timer;
            const timeout = new Promise((_, reject) => {
                timer = setTimeout(() => reject(new Error(`health check timed out after ${timeoutMs} ms`)), timeoutMs);
            });
            try {
                await Promise.race([healthCheck(), timeout]);
            } catch (err) {
                console.error("Health check failed:", err);
                return res.status(503).json({ status: "error", database });
            } finally {
                clearTimeout(timer);
            }
            res.json({ status: "ok", database, uptime: Math.floor(process.uptime()), version: "v1" });
        },
    };
}
