import { secondsToWindowEnd, windowPosition } from "./slidingWindow.js";

const MAX_ENTRIES = 50_000;
const PURGE_EVERY_MS = 1000;

// Fixed-window counters in this process' memory. The number of names is capped so that someone
// using many IPs cannot use up the memory: expired ones go first, then the least recently used (every hit moves its
// name to the end of the Map, so the ones at the front are the ones that have gone longest without a request).
export function createMemoryStore({ now = () => Date.now(), maxEntries = MAX_ENTRIES } = {}) {
    const entries = new Map(); // name -> { index, count, expiresAt }
    let lastPurgeAt = -Infinity;

    function makeRoom(nowMs) {
        if (entries.size < maxEntries) return;
        // the expired scan is O(n): at most once a second, so a flood of new names cannot make every request pay for it
        if (nowMs - lastPurgeAt >= PURGE_EVERY_MS) {
            lastPurgeAt = nowMs;
            for (const [name, entry] of entries) {
                if (entry.expiresAt <= nowMs) entries.delete(name);
            }
        }
        for (const name of entries.keys()) {
            if (entries.size < maxEntries) return;
            entries.delete(name);
        }
    }

    return {
        async hit(name, limit, windowMs) {
            const nowMs = now();
            const { index, elapsedMs } = windowPosition(nowMs, windowMs);
            let entry = entries.get(name);
            if (!entry) makeRoom(nowMs);
            else entries.delete(name); // re-inserted below: most recently used goes last
            if (!entry || entry.index !== index) entry = { index, count: 0, expiresAt: (index + 1) * windowMs };
            entries.set(name, entry);
            const resetSeconds = secondsToWindowEnd(elapsedMs, windowMs);
            if (entry.count + 1 > limit) return { allowed: false, limit, remaining: 0, resetSeconds };
            entry.count += 1;
            return { allowed: true, limit, remaining: Math.max(0, limit - entry.count), resetSeconds };
        },
        size: () => entries.size,
    };
}
