import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createClient } from "redis";
import { createRedisStore } from "../src/rateLimit/redisStore.js";

// Needs a throwaway Redis: set TEST_REDIS_URL (see .env.example). Without it these tests are skipped.
const TEST_REDIS_URL = process.env.TEST_REDIS_URL;
const skip = !TEST_REDIS_URL;

const WINDOW = 60_000;
// Fixed clock a second into a window, so a slow run cannot cross into the next window
const NOW = Math.floor(Date.now() / WINDOW) * WINDOW + 1000;
// Own key prefix: the test never touches (or deletes) anything else
const PREFIX = `rl-test-${randomBytes(6).toString("hex")}`;

let client;

// Deletes only the keys of this test run
async function cleanUp() {
    const keys = [];
    for await (const batch of client.scanIterator({ MATCH: `${PREFIX}:*`, COUNT: 100 })) keys.push(...[batch].flat());
    if (keys.length) await client.del(keys);
}

before(async () => {
    if (skip) return;
    client = createClient({ url: TEST_REDIS_URL });
    client.on("error", () => {}); // a failing connection shows up as a failing test, with no URL in the output
    await client.connect();
}, { skip });

after(async () => {
    if (skip || !client) return;
    await cleanUp();
    await client.close();
}, { skip });

const newStore = (now = () => NOW) => createRedisStore({ client, timeoutMs: 2000, now, keyPrefix: PREFIX });

test("redis: 50 simultaneous hits with limit 10 let exactly 10 through", { skip }, async () => {
    const store = newStore();
    const results = await Promise.all(Array.from({ length: 50 }, () => store.hit("burst", 10, WINDOW)));
    assert.equal(results.filter((r) => r.allowed).length, 10);
    assert.equal(results.filter((r) => !r.allowed).length, 40);
    assert.equal(await client.get(`${PREFIX}:burst:${Math.floor(NOW / WINDOW)}`), "10"); // the 40 rejected did not increment
});

test("redis: the counters expire (at most 2 windows)", { skip }, async () => {
    const store = newStore();
    await store.hit("ttl", 10, WINDOW);
    const ttl = await client.pTTL(`${PREFIX}:ttl:${Math.floor(NOW / WINDOW)}`);
    assert.ok(ttl > 0 && ttl <= 2 * WINDOW, `ttl=${ttl}`);
});

test("redis: the script works again after SCRIPT FLUSH (NOSCRIPT path)", { skip }, async () => {
    const store = newStore();
    assert.equal((await store.hit("flush", 5, WINDOW)).allowed, true);
    await client.scriptFlush();
    const afterFlush = await store.hit("flush", 5, WINDOW);
    assert.equal(afterFlush.allowed, true);
    assert.equal(afterFlush.remaining, 3);
    assert.equal((await store.hit("flush", 5, WINDOW)).remaining, 2); // EVALSHA works again
});

test("redis: the real script follows the sliding formula (previous full, 30 % elapsed: 3 of 10 pass)", { skip }, async () => {
    const clock = { t: NOW - 1000 }; // start of a window
    const store = newStore(() => clock.t);
    for (let i = 0; i < 10; i++) await store.hit("edge", 10, WINDOW);
    clock.t += WINDOW + 18_000;
    const allowed = [];
    for (let i = 0; i < 5; i++) allowed.push((await store.hit("edge", 10, WINDOW)).allowed);
    assert.deepEqual(allowed, [true, true, true, false, false]);
});
