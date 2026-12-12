import { createHash } from "node:crypto";
import { estimateSliding, secondsToWindowEnd, windowPosition } from "./slidingWindow.js";

// Reads both counters, estimates the use (same formula as estimateSliding) and, if one more hit fits,
// increments the current one. All in one script: two simultaneous requests cannot both pass the limit.
// A rejected hit does not increment. KEYS: current, previous. ARGV: limit, windowMs, elapsedMs.
export const SLIDING_WINDOW_SCRIPT = `
local current = tonumber(redis.call('GET', KEYS[1]) or '0')
local previous = tonumber(redis.call('GET', KEYS[2]) or '0')
local limit = tonumber(ARGV[1])
local windowMs = tonumber(ARGV[2])
local elapsedMs = tonumber(ARGV[3])
local estimate = previous * (windowMs - elapsedMs) / windowMs + current
if estimate + 1 > limit then
    return {0, current, previous}
end
current = redis.call('INCR', KEYS[1])
redis.call('PEXPIRE', KEYS[1], 2 * windowMs)
return {1, current, previous}
`;

const SCRIPT_SHA = createHash("sha1").update(SLIDING_WINDOW_SCRIPT).digest("hex");

// Runs `task` with a time limit; the task keeps running in the background if it is late
function withTimeout(task, timeoutMs) {
    let timer;
    const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("Redis timeout")), timeoutMs);
    });
    return Promise.race([task, timeout]).finally(() => clearTimeout(timer));
}

const isNoScript = (err) => typeof err?.message === "string" && err.message.startsWith("NOSCRIPT");

// Sliding window counter on Redis (`client` is a node-redis v6 client). Keys: rl:<name>:<window index>.
// `name` never holds a key or a hash (see the middleware), so nothing secret reaches Redis.
export function createRedisStore({ client, timeoutMs = 100, now = () => Date.now(), keyPrefix = "rl" }) {
    async function runScript(options) {
        try {
            return await client.evalSha(SCRIPT_SHA, options);
        } catch (err) {
            if (!isNoScript(err)) throw err;
            // the server lost its script cache (restart, SCRIPT FLUSH): EVAL runs it and caches it again
            return client.eval(SLIDING_WINDOW_SCRIPT, options);
        }
    }

    return {
        async hit(name, limit, windowMs) {
            const nowMs = now();
            const { index, elapsedMs } = windowPosition(nowMs, windowMs);
            const options = {
                keys: [`${keyPrefix}:${name}:${index}`, `${keyPrefix}:${name}:${index - 1}`],
                arguments: [String(limit), String(windowMs), String(elapsedMs)],
            };
            const reply = await withTimeout(runScript(options), timeoutMs);
            if (!Array.isArray(reply) || reply.length < 3) throw new Error("Unexpected reply from Redis");
            const [allowed, current, previous] = reply.map(Number);
            const resetSeconds = secondsToWindowEnd(elapsedMs, windowMs);
            if (!allowed) return { allowed: false, limit, remaining: 0, resetSeconds };
            const used = estimateSliding({ previous, current, elapsedMs, windowMs });
            return { allowed: true, limit, remaining: Math.max(0, Math.floor(limit - used)), resetSeconds };
        },
    };
}
