export const SESSION_CLEANUP_INTERVAL_MS = 6 * 60 * 60 * 1000;

// Deletes the expired sessions once now and then every `intervalMs`. Returns the function that stops it.
// The timer is unref'd (it never keeps the process alive) and a failure is only logged, with the error code
// (the message could carry connection details): it never takes the server down.
export function startSessionCleanup({ sessionsRepository, intervalMs = SESSION_CLEANUP_INTERVAL_MS, now = () => new Date(), logger = console }) {
    const run = async () => {
        try {
            const removed = await sessionsRepository.deleteExpired(now());
            logger.log(`Expired sessions removed: ${removed}`);
        } catch (err) {
            logger.warn(`Could not remove the expired sessions${err?.code ? ` [${err.code}]` : ""}`);
        }
    };
    run();
    const timer = setInterval(run, intervalMs);
    timer.unref();
    return () => clearInterval(timer);
}
