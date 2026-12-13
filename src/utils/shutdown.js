// Graceful shutdown (Render sends SIGTERM on every deploy): stop accepting connections, wait for the ones in flight
// (up to `timeoutMs`, then drop them), run the closers (Postgres pool, Redis client, timers) and exit with code 0.
// Pure of process globals: `exit`, `logger` and the signals' registration are injected, so it can be tested.
export const SHUTDOWN_TIMEOUT_MS = 10_000;

// Resolves when the server has closed (every connection ended) or after `timeoutMs`, dropping what is left
function closeServer(server, timeoutMs) {
    return new Promise((resolve) => {
        const timer = setTimeout(() => {
            server.closeAllConnections?.();
            resolve("timeout");
        }, timeoutMs);
        server.close(() => {
            clearTimeout(timer);
            resolve("closed");
        });
        // keep-alive connections without a request in flight would hold close() until they time out
        server.closeIdleConnections?.();
    });
}

export function createShutdown({ server, closers = [], timeoutMs = SHUTDOWN_TIMEOUT_MS, exit = process.exit, logger = console }) {
    let started = false;

    return async function shutdown(signal) {
        if (started) return; // a second signal while closing does nothing
        started = true;
        logger.log(`${signal} received: shutting down`);
        const result = await closeServer(server, timeoutMs);
        if (result === "timeout") logger.warn(`Connections still open after ${timeoutMs} ms: closed by force`);
        for (const close of closers) {
            try {
                await close();
            } catch {
                // fixed message: the error text could carry connection details
                logger.warn("A resource could not be closed cleanly");
            }
        }
        exit(0);
    };
}

// Registers the handler for SIGTERM and SIGINT
export function registerShutdown(shutdown, processLike = process) {
    for (const signal of ["SIGTERM", "SIGINT"]) processLike.on(signal, () => shutdown(signal));
}
