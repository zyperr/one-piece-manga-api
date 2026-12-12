import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createApp } from "../src/app.js";
import { buildRateLimitConfig, parseTrustProxy } from "../src/config/env.js";
import { estimateSliding } from "../src/rateLimit/slidingWindow.js";
import { createMemoryStore } from "../src/rateLimit/memoryStore.js";
import { createRedisStore, SLIDING_WINDOW_SCRIPT } from "../src/rateLimit/redisStore.js";
import { createFallbackStore } from "../src/rateLimit/fallbackStore.js";
import { ipBucket } from "../src/rateLimit/ipBucket.js";
import { sha256Hex } from "../src/utils/authCrypto.js";
import { createJsonStore } from "../src/repositories/jsonStore.js";
import { createChaptersRepository } from "../src/repositories/chapters.repository.js";
import { createVolumesRepository } from "../src/repositories/volumes.repository.js";
import { createArcsRepository } from "../src/repositories/arcs.repository.js";
import { createCharactersRepository } from "../src/repositories/characters.repository.js";
import { createDevilFruitsRepository } from "../src/repositories/devilFruits.repository.js";
import { createOrganizationsRepository } from "../src/repositories/organizations.repository.js";
import { buildAuthConfig } from "../src/config/env.js";
import { hashApiKey } from "../src/utils/apiKeys.js";
import { createMemoryAuthRepositories, createTestApiKey } from "./helpers/memoryAuthRepositories.js";

const quiet = (fn) => async () => {
    const original = console.warn;
    console.warn = () => {};
    try {
        await fn();
    } finally {
        console.warn = original;
    }
};

// ---------- T1: config ----------

test("buildRateLimitConfig: defaults, valid values, and bad values fall back to the default with a fixed warning", quiet(() => {
    assert.deepEqual(buildRateLimitConfig({}), { windowSeconds: 60, anonymous: 30, apiKey: 120, ip: 300, auth: 10, redisUrl: "", redisTimeoutMs: 100, healthCacheSeconds: 5 });
    const custom = buildRateLimitConfig({ RATE_LIMIT_WINDOW_SECONDS: "10", RATE_LIMIT_ANONYMOUS: "5", RATE_LIMIT_API_KEY: "7", RATE_LIMIT_IP: "9", RATE_LIMIT_AUTH: "2", REDIS_URL: "redis://localhost:6379" });
    assert.deepEqual([custom.windowSeconds, custom.anonymous, custom.apiKey, custom.ip, custom.auth, custom.redisUrl], [10, 5, 7, 9, 2, "redis://localhost:6379"]);
    for (const bad of ["0", "-5", "1.5", "abc", "1e3", " ", "99999999999999999999"]) {
        assert.equal(buildRateLimitConfig({ RATE_LIMIT_ANONYMOUS: bad }).anonymous, 30, `anonymous=${bad}`);
        assert.equal(buildRateLimitConfig({ RATE_LIMIT_IP: bad }).ip, 300, `ip=${bad}`);
    }
}));

test("buildRateLimitConfig: the warning names the variable but never prints its value", () => {
    const logged = [];
    const original = console.warn;
    console.warn = (...args) => logged.push(args.join(" "));
    try {
        buildRateLimitConfig({ RATE_LIMIT_AUTH: "secret-looking-value" });
    } finally {
        console.warn = original;
    }
    assert.equal(logged.length, 1);
    assert.ok(logged[0].includes("RATE_LIMIT_AUTH"));
    assert.ok(!logged[0].includes("secret-looking-value"));
});

test("parseTrustProxy: unset is false, an integer >= 1 is that number, anything else (true, abc, 0, -1, 1.5) is false", quiet(() => {
    assert.equal(parseTrustProxy(undefined), false);
    assert.equal(parseTrustProxy(""), false);
    assert.equal(parseTrustProxy("1"), 1);
    assert.equal(parseTrustProxy("3"), 3);
    for (const bad of ["true", "abc", "0", "-1", "1.5", "false", "99999999999999999999"]) assert.equal(parseTrustProxy(bad), false, bad);
}));

// ---------- T2: stores ----------

const WINDOW = 60_000;
const clockAt = (start = 0) => {
    const clock = { t: start, now: () => clock.t };
    return clock;
};

test("estimateSliding: weighs the previous window by the time left; edge between windows", () => {
    assert.equal(estimateSliding({ previous: 10, current: 0, elapsedMs: 0, windowMs: WINDOW }), 10);
    assert.equal(estimateSliding({ previous: 10, current: 0, elapsedMs: 18_000, windowMs: WINDOW }), 7); // previous full, 30 % elapsed
    assert.equal(estimateSliding({ previous: 10, current: 4, elapsedMs: 30_000, windowMs: WINDOW }), 9);
    assert.equal(estimateSliding({ previous: 10, current: 2, elapsedMs: WINDOW, windowMs: WINDOW }), 2);
});

// Fake node-redis client: runs the same logic as the Lua script, keeps TTLs, and can simulate NOSCRIPT, errors and delays
function createFakeRedisClient({ now }) {
    const sha1 = (text) => createHash("sha1").update(text).digest("hex");
    const fake = {
        counters: new Map(),
        expiries: new Map(),
        loaded: new Set(),
        calls: { evalSha: 0, eval: 0 },
        lastOptions: null,
        failWith: null,
        delayMs: 0,
        flush() {
            fake.loaded.clear();
        },
        run(options) {
            const [currentKey, previousKey] = options.keys;
            const [limit, windowMs, elapsedMs] = options.arguments.map(Number);
            let current = fake.counters.get(currentKey) ?? 0;
            const previous = fake.counters.get(previousKey) ?? 0;
            if (previous * (windowMs - elapsedMs) / windowMs + current + 1 > limit) return [0, current, previous];
            current += 1;
            fake.counters.set(currentKey, current);
            fake.expiries.set(currentKey, 2 * windowMs);
            return [1, current, previous];
        },
        async respond(options) {
            fake.lastOptions = options;
            if (fake.failWith) throw fake.failWith;
            if (fake.delayMs) await new Promise((resolve) => setTimeout(resolve, fake.delayMs));
            return fake.run(options);
        },
        async evalSha(sha, options) {
            fake.calls.evalSha += 1;
            if (!fake.loaded.has(sha)) throw new Error("NOSCRIPT No matching script. Please use EVAL.");
            return fake.respond(options);
        },
        async eval(script, options) {
            fake.calls.eval += 1;
            fake.loaded.add(sha1(script));
            return fake.respond(options);
        },
    };
    return fake;
}

test("redisStore: sliding window at the edge between windows (previous full, 30 % elapsed) lets exactly 3 of 10 through", async () => {
    const clock = clockAt(0);
    const client = createFakeRedisClient({ now: clock.now });
    const store = createRedisStore({ client, timeoutMs: 1000, now: clock.now });
    for (let i = 0; i < 10; i++) assert.equal((await store.hit("ip:a", 10, WINDOW)).allowed, true);
    assert.equal((await store.hit("ip:a", 10, WINDOW)).allowed, false);

    clock.t = WINDOW + 18_000; // next window, 30 % elapsed: the previous one still weighs 7
    const results = [];
    for (let i = 0; i < 5; i++) results.push(await store.hit("ip:a", 10, WINDOW));
    assert.deepEqual(results.map((r) => r.allowed), [true, true, true, false, false]);
    assert.equal(results[2].remaining, 0);
});

test("redisStore: a rejected hit does not increment, results are whole numbers and keys are rl:<name>:<window> with a TTL of 2 windows", async () => {
    const clock = clockAt(5 * WINDOW + 1234);
    const client = createFakeRedisClient({ now: clock.now });
    const store = createRedisStore({ client, timeoutMs: 1000, now: clock.now });
    const first = await store.hit("key:abc", 2, WINDOW);
    await store.hit("key:abc", 2, WINDOW);
    const denied = [await store.hit("key:abc", 2, WINDOW), await store.hit("key:abc", 2, WINDOW)];
    assert.deepEqual(first, { allowed: true, limit: 2, remaining: 1, resetSeconds: 59 });
    for (const d of denied) {
        assert.equal(d.allowed, false);
        assert.equal(d.remaining, 0);
        assert.ok(Number.isInteger(d.resetSeconds) && d.resetSeconds >= 1);
    }
    assert.equal(client.counters.get("rl:key:abc:5"), 2); // the two rejected hits added nothing
    assert.deepEqual(client.lastOptions.keys, ["rl:key:abc:5", "rl:key:abc:4"]);
    assert.ok(client.lastOptions.arguments.every((value) => typeof value === "string"));
    assert.equal(client.expiries.get("rl:key:abc:5"), 2 * WINDOW);
    assert.ok(SLIDING_WINDOW_SCRIPT.includes("estimate + 1 > limit"));
});

test("redisStore: resetSeconds is at least 1 even in the last millisecond of the window", async () => {
    const clock = clockAt(WINDOW - 1);
    const store = createRedisStore({ client: createFakeRedisClient({ now: clock.now }), now: clock.now });
    assert.equal((await store.hit("x", 5, WINDOW)).resetSeconds, 1);
});

test("redisStore: NOSCRIPT is answered with EVAL (which caches the script); EVALSHA is used afterwards and again after a flush", async () => {
    const clock = clockAt(0);
    const client = createFakeRedisClient({ now: clock.now });
    const store = createRedisStore({ client, now: clock.now });
    assert.equal((await store.hit("n", 100, WINDOW)).allowed, true);
    assert.deepEqual(client.calls, { evalSha: 1, eval: 1 });
    await store.hit("n", 100, WINDOW);
    assert.deepEqual(client.calls, { evalSha: 2, eval: 1 });
    client.flush();
    assert.equal((await store.hit("n", 100, WINDOW)).allowed, true);
    assert.deepEqual(client.calls, { evalSha: 3, eval: 2 });
});

test("redisStore: other errors are not hidden, and a late reply makes the call fail after the time limit", async () => {
    const client = createFakeRedisClient({ now: () => 0 });
    const store = createRedisStore({ client, timeoutMs: 10, now: () => 0 });
    client.failWith = new Error("ERR something else");
    await assert.rejects(store.hit("x", 5, WINDOW), /something else/);
    client.failWith = null;
    client.delayMs = 80;
    await assert.rejects(store.hit("x", 5, WINDOW), /timeout/i);
    await new Promise((resolve) => setTimeout(resolve, 100)); // let the late reply finish quietly
});

test("memoryStore: fixed window with remaining and reset; a new window starts from zero; rejected hits do not count", async () => {
    const clock = clockAt(10_000);
    const store = createMemoryStore({ now: clock.now });
    assert.deepEqual(await store.hit("a", 2, WINDOW), { allowed: true, limit: 2, remaining: 1, resetSeconds: 50 });
    assert.deepEqual(await store.hit("a", 2, WINDOW), { allowed: true, limit: 2, remaining: 0, resetSeconds: 50 });
    assert.deepEqual(await store.hit("a", 2, WINDOW), { allowed: false, limit: 2, remaining: 0, resetSeconds: 50 });
    assert.equal((await store.hit("b", 2, WINDOW)).remaining, 1); // names are independent
    clock.t = WINDOW; // next window
    assert.deepEqual(await store.hit("a", 2, WINDOW), { allowed: true, limit: 2, remaining: 1, resetSeconds: 60 });
});

test("memoryStore: never keeps more than 50 000 names", async () => {
    const clock = clockAt(0);
    const store = createMemoryStore({ now: clock.now });
    for (let i = 0; i < 50_001; i++) await store.hit(`ip:${i}`, 5, WINDOW);
    assert.equal(store.size(), 50_000);
    // the oldest one was dropped: it starts again from zero; the newest one is still counted
    assert.equal((await store.hit("ip:50000", 5, WINDOW)).remaining, 3);
    assert.ok(store.size() <= 50_000);
});

test("memoryStore: when full it drops the expired names first, then the least recently used", async () => {
    const clock = clockAt(0);
    const store = createMemoryStore({ now: clock.now, maxEntries: 3 });
    for (const name of ["a", "b", "c"]) await store.hit(name, 5, WINDOW);
    clock.t = WINDOW + 1; // all three expired
    await store.hit("d", 5, WINDOW);
    assert.equal(store.size(), 1);

    const full = createMemoryStore({ now: clock.now, maxEntries: 3 });
    for (const name of ["a", "b", "c"]) await full.hit(name, 5, WINDOW);
    await full.hit("d", 5, WINDOW); // none expired: "a" (the oldest) goes
    assert.equal(full.size(), 3);
    assert.equal((await full.hit("a", 5, WINDOW)).remaining, 4); // fresh again
    assert.equal((await full.hit("c", 5, WINDOW)).remaining, 3); // "c" kept its count (second hit)
});

test("memoryStore: a name used recently survives the eviction; the one unused for longest goes", async () => {
    const clock = clockAt(0);
    const store = createMemoryStore({ now: clock.now, maxEntries: 3 });
    for (const name of ["a", "b", "c"]) await store.hit(name, 5, WINDOW);
    await store.hit("a", 5, WINDOW); // "a" is the oldest inserted but now the most recently used
    await store.hit("d", 5, WINDOW); // full: "b" (least recently used) goes, not "a"
    assert.equal(store.size(), 3);
    assert.equal((await store.hit("a", 5, WINDOW)).remaining, 2); // kept its count (third hit)
    assert.equal((await store.hit("c", 5, WINDOW)).remaining, 3); // kept its count (second hit)
    assert.equal((await store.hit("b", 5, WINDOW)).remaining, 4); // dropped: fresh again
});

test("memoryStore: a rejected hit also counts as use for the eviction order", async () => {
    const clock = clockAt(0);
    const store = createMemoryStore({ now: clock.now, maxEntries: 2 });
    await store.hit("a", 1, WINDOW);
    await store.hit("b", 1, WINDOW);
    assert.equal((await store.hit("a", 1, WINDOW)).allowed, false); // rejected, but "a" is now the most recent
    await store.hit("c", 1, WINDOW); // "b" goes
    assert.equal((await store.hit("a", 1, WINDOW)).allowed, false); // "a" still remembers it is spent
    assert.equal((await store.hit("b", 1, WINDOW)).allowed, true);
});

test("fallbackStore: uses the primary; on error or delay that one request is answered in memory; mode() follows the state of Redis", async () => {
    const clock = clockAt(0);
    const client = createFakeRedisClient({ now: clock.now });
    const primary = createRedisStore({ client, timeoutMs: 10, now: clock.now });
    const logger = { warn: () => {} };
    const state = { ready: false };
    const store = createFallbackStore({ primary, fallback: createMemoryStore({ now: clock.now }), isPrimaryReady: () => state.ready, now: clock.now, logger });
    assert.equal(store.mode(), "memory"); // the client is not ready yet
    state.ready = true;
    assert.equal(store.mode(), "redis"); // ready: no request has to go first

    assert.equal((await store.hit("x", 3, WINDOW)).remaining, 2);
    assert.equal(store.mode(), "redis");

    client.failWith = new Error("connection refused");
    const afterError = await store.hit("x", 3, WINDOW);
    assert.equal(afterError.allowed, true);
    assert.equal(store.mode(), "memory");

    clock.t += 10_000; // the circuit is closed again: Redis is tried
    client.failWith = null;
    client.delayMs = 80;
    assert.equal((await store.hit("x", 3, WINDOW)).allowed, true);
    assert.equal(store.mode(), "memory");

    clock.t += 10_000;
    client.delayMs = 0;
    await store.hit("x", 3, WINDOW);
    assert.equal(store.mode(), "redis");
    await new Promise((resolve) => setTimeout(resolve, 100));
});

test("fallbackStore mode(): redis only while the client is ready and the circuit is not open, whichever answered last", async () => {
    const clock = clockAt(0);
    const client = createFakeRedisClient({ now: clock.now });
    const state = { ready: true };
    const store = createFallbackStore({ primary: createRedisStore({ client, now: clock.now }), fallback: createMemoryStore({ now: clock.now }), isPrimaryReady: () => state.ready, now: clock.now, logger: { warn: () => {} } });
    assert.equal(store.mode(), "redis"); // ready and nothing failed: before any request

    state.ready = false; // the client lost its connection
    assert.equal(store.mode(), "memory");
    await store.hit("x", 5, WINDOW); // Redis answers nothing here, but the client is not ready: still memory
    assert.equal(store.mode(), "memory");
    state.ready = true;
    assert.equal(store.mode(), "redis");

    client.failWith = new Error("down"); // the client says ready but the commands fail: the circuit opens
    await store.hit("x", 5, WINDOW);
    assert.equal(store.mode(), "memory");
    clock.t += 10_000; // the pause is over, but Redis has not answered yet: still not redis
    assert.equal(store.mode(), "memory");
    client.failWith = null;
    await store.hit("x", 5, WINDOW);
    assert.equal(store.mode(), "redis");
});

test("fallbackStore: the memory fallback still limits while Redis is down", async () => {
    const clock = clockAt(0);
    const client = createFakeRedisClient({ now: clock.now });
    client.failWith = new Error("down");
    const store = createFallbackStore({ primary: createRedisStore({ client, now: clock.now }), fallback: createMemoryStore({ now: clock.now }), now: clock.now, logger: { warn: () => {} } });
    const allowed = [];
    for (let i = 0; i < 4; i++) allowed.push((await store.hit("x", 3, WINDOW)).allowed);
    assert.deepEqual(allowed, [true, true, true, false]);
});

test("fallbackStore: the warning has a fixed message, appears once a minute and never carries the error text", async () => {
    const clock = clockAt(0);
    const client = createFakeRedisClient({ now: clock.now });
    client.failWith = new Error("connect to rediss://user:hunter2@host failed");
    const logged = [];
    const store = createFallbackStore({ primary: createRedisStore({ client, now: clock.now }), fallback: createMemoryStore({ now: clock.now }), now: clock.now, logger: { warn: (...args) => logged.push(args.join(" ")) } });
    for (let i = 0; i < 5; i++) {
        clock.t += 1000;
        await store.hit("x", 100, WINDOW);
    }
    assert.equal(logged.length, 1);
    clock.t += 60_000;
    await store.hit("x", 100, WINDOW);
    assert.equal(logged.length, 2);
    assert.equal(logged[0], logged[1]);
    assert.ok(!logged.join(" ").includes("hunter2"));
});

test("fallbackStore: without a primary (no REDIS_URL) it is always memory, without warnings", async () => {
    const logged = [];
    const store = createFallbackStore({ fallback: createMemoryStore(), logger: { warn: (...args) => logged.push(args) } });
    assert.equal(store.mode(), "memory");
    assert.equal((await store.hit("x", 2, WINDOW)).allowed, true);
    assert.equal(store.mode(), "memory");
    assert.deepEqual(logged, []);
});

// A fallback store whose primary counts how many times Redis was tried
function circuitSetup() {
    const clock = clockAt(0);
    const client = createFakeRedisClient({ now: clock.now });
    const redis = createRedisStore({ client, timeoutMs: 1000, now: clock.now });
    const tries = { count: 0 };
    const primary = { hit: (...args) => (tries.count += 1, redis.hit(...args)) };
    const store = createFallbackStore({ primary, fallback: createMemoryStore({ now: clock.now }), now: clock.now, logger: { warn: () => {} }, circuitOpenMs: 10_000 });
    return { clock, client, tries, store };
}

test("fallbackStore circuit: after a failure Redis is not called for circuitOpenMs; then one request tries it again", async () => {
    const { clock, client, tries, store } = circuitSetup();
    client.failWith = new Error("down");
    await store.hit("x", 1000, WINDOW);
    assert.equal(tries.count, 1);

    for (let i = 0; i < 100; i++) {
        clock.t += 50; // 5 s in total: still inside the 10 s
        await store.hit("x", 1000, WINDOW);
    }
    assert.equal(tries.count, 1, "no Redis calls while the circuit is open");
    assert.equal(store.mode(), "memory");

    clock.t += 5_000; // 10 s since the failure
    client.failWith = null;
    await store.hit("x", 1000, WINDOW);
    assert.equal(tries.count, 2, "the next request tries Redis again");
    assert.equal(store.mode(), "redis");
    await store.hit("x", 1000, WINDOW);
    assert.equal(tries.count, 3, "and it keeps using Redis once it answered");
});

test("fallbackStore circuit: a failed retry opens it again for another circuitOpenMs", async () => {
    const { clock, client, tries, store } = circuitSetup();
    client.failWith = new Error("down");
    await store.hit("x", 1000, WINDOW);
    clock.t += 10_000;
    await store.hit("x", 1000, WINDOW); // the retry fails
    assert.equal(tries.count, 2);
    clock.t += 9_999;
    await store.hit("x", 1000, WINDOW);
    assert.equal(tries.count, 2);
    clock.t += 1;
    await store.hit("x", 1000, WINDOW);
    assert.equal(tries.count, 3);
});

test("fallbackStore circuit: while a retry is in flight the other requests use memory", async () => {
    const { clock, client, tries, store } = circuitSetup();
    client.failWith = new Error("down");
    await store.hit("x", 1000, WINDOW);
    clock.t += 10_000;
    client.failWith = null;
    client.delayMs = 20;
    await Promise.all(Array.from({ length: 5 }, () => store.hit("x", 1000, WINDOW)));
    assert.equal(tries.count, 2, "one probe only");
});

// ---------- T10: ipBucket ----------

test("ipBucket: IPv4 as is, IPv4-mapped IPv6 as IPv4, other IPv6 by its /64, anything else unchanged", () => {
    assert.equal(ipBucket("1.2.3.4"), "1.2.3.4");
    assert.equal(ipBucket("::ffff:1.2.3.4"), "1.2.3.4");
    assert.equal(ipBucket("::FFFF:102:304"), "1.2.3.4");
    assert.equal(ipBucket("0:0:0:0:0:ffff:1.2.3.4"), "1.2.3.4");
    assert.equal(ipBucket("2001:0db8:0001:0002:aaaa:bbbb:cccc:dddd"), "2001:db8:1:2::/64");
    assert.equal(ipBucket("2001:db8:1:2:aaaa:bbbb:cccc:dddd"), "2001:db8:1:2::/64");
    assert.equal(ipBucket("2001:db8:1:2::1"), "2001:db8:1:2::/64");
    assert.equal(ipBucket("2001:db8::1"), "2001:db8:0:0::/64");
    assert.equal(ipBucket("2001:db8:1:2::"), "2001:db8:1:2::/64");
    assert.equal(ipBucket("::1"), "0:0:0:0::/64");
    assert.equal(ipBucket("::"), "0:0:0:0::/64");
    assert.equal(ipBucket("fe80::1%eth0"), "fe80:0:0:0::/64");
    assert.equal(ipBucket("64:ff9b::1.2.3.4"), "64:ff9b:0:0::/64");
    for (const bad of ["unknown", "", "1.2.3", "2001:db8::zz", "not an ip", undefined]) assert.equal(ipBucket(bad), bad);
    assert.notEqual(ipBucket("2001:db8:1:2::1"), ipBucket("2001:db8:1:3::1")); // another /64
});

// ---------- T3: middleware and order in the app ----------

const PEPPER = "test-pepper-for-the-rate-limit-tests-0123";
const authConfig = buildAuthConfig({ API_KEY_PEPPER: PEPPER });
const memoryAuth = createMemoryAuthRepositories();
let dataFile, KEY_A, KEY_B, KEY_A_ID;

const repositories = (file) => {
    const store = createJsonStore(file);
    return {
        chaptersRepository: createChaptersRepository(store),
        volumesRepository: createVolumesRepository(store),
        arcsRepository: createArcsRepository(store),
        charactersRepository: createCharactersRepository(store),
        devilFruitsRepository: createDevilFruitsRepository(store),
        organizationsRepository: createOrganizationsRepository(store),
    };
};

before(async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "op-rate-limit-"));
    dataFile = path.join(dir, "data.json");
    await writeFile(dataFile, JSON.stringify({ Chapters: [{ id: "id-1", Text: "Chapter 1", Chapter: 1, Volume: 1, CoverCharacters: ["Luffy"], TotalPagesPerVolume: 200, VolumeTitle: "Title", Cover: "https://img.example/volume-1.png" }], Volumes: [], Arcs: [], Characters: [], DevilFruits: [], Organizations: [] }));
    const a = await createTestApiKey(memoryAuth, PEPPER, { githubId: 1 });
    const b = await createTestApiKey(memoryAuth, PEPPER, { githubId: 2 });
    [KEY_A, KEY_A_ID, KEY_B] = [a.key, a.keyId, b.key];
});

// A throwaway app with small limits and a fake clock. Returns { url, clock, names } (names: every name sent to a store)
const APP_ORIGIN = "http://localhost:8080";
const loginConfig = buildAuthConfig({ GITHUB_CLIENT_ID: "test-client-id", GITHUB_CLIENT_SECRET: "test-client-secret-value", GITHUB_CALLBACK_URL: `${APP_ORIGIN}/auth/github/callback`, APP_ORIGIN, API_KEY_PEPPER: PEPPER });
const fakeGithubClient = { authorizeUrl: () => "https://github.example/authorize" }; // login never reaches GitHub here

// A logged-in person straight in the repositories; returns the cookie header and their id
async function sessionFor(githubId) {
    const user = await memoryAuth.usersRepository.upsertFromGithub({ githubId, login: `user-${githubId}`, avatarUrl: null, role: "user" });
    const sessionId = `session-${githubId}-for-the-rate-limit-tests`;
    await memoryAuth.sessionsRepository.create({ idHash: sha256Hex(sessionId), userId: user.id, expiresAt: new Date(Date.now() + 3_600_000) });
    return { cookie: `op_session=${sessionId}`, userId: user.id };
}

// `login: true` turns on /auth and /account (with in-memory users and sessions)
async function withLimitedApp({ limits = {}, trustProxy, healthCheck = async () => {}, login = false }, run) {
    const clock = clockAt(1_000_000);
    const names = [];
    const spy = (store) => ({ ...store, hit: (name, ...rest) => (names.push(name), store.hit(name, ...rest)) });
    const identityStore = createFallbackStore({ fallback: spy(createMemoryStore({ now: clock.now })), now: clock.now });
    const app = createApp({
        ...repositories(dataFile),
        imageService: {},
        authConfig: login ? loginConfig : authConfig,
        apiKeysRepository: memoryAuth.apiKeysRepository,
        ...(login ? { usersRepository: memoryAuth.usersRepository, sessionsRepository: memoryAuth.sessionsRepository, githubClient: fakeGithubClient } : {}),
        healthCheck,
        trustProxy,
        rateLimitStore: identityStore,
        ipShieldStore: spy(createMemoryStore({ now: clock.now })),
        rateLimits: { windowSeconds: 60, anonymous: 1000, apiKey: 1000, ip: 1000, auth: 1000, ...limits },
    });
    const srv = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
    try {
        await run({ url: `http://localhost:${srv.address().port}`, clock, names });
    } finally {
        srv.close();
    }
}

const statuses = async (url, count, headers = {}) => {
    const out = [];
    for (let i = 0; i < count; i++) out.push((await fetch(url, { headers })).status);
    return out;
};

test("without a key the anonymous limit cuts; with a key the key limit cuts; the counters are separate", async () => {
    await withLimitedApp({ limits: { anonymous: 3, apiKey: 5 } }, async ({ url }) => {
        const chapters = `${url}/api/v1/chapters`;
        assert.deepEqual(await statuses(chapters, 5), [200, 200, 200, 429, 429]);
        // the anonymous counter is spent, the key ones are not
        assert.deepEqual(await statuses(chapters, 6, { "x-api-key": KEY_A }), [200, 200, 200, 200, 200, 429]);
        // another key has its own counter
        assert.deepEqual(await statuses(chapters, 1, { "x-api-key": KEY_B }), [200]);
        assert.deepEqual(await statuses(chapters, 1), [429]);
    });
});

test("limited responses carry RateLimit-Limit, -Remaining and -Reset; 429 adds Retry-After, no-store and the fixed body", async () => {
    await withLimitedApp({ limits: { anonymous: 2 } }, async ({ url, clock }) => {
        const chapters = `${url}/api/v1/chapters`;
        const first = await fetch(chapters);
        assert.equal(first.status, 200);
        assert.equal(first.headers.get("ratelimit-limit"), "2");
        assert.equal(first.headers.get("ratelimit-remaining"), "1");
        assert.match(first.headers.get("ratelimit-reset"), /^\d+$/);
        assert.equal(first.headers.get("retry-after"), null);
        assert.equal((await fetch(chapters)).headers.get("ratelimit-remaining"), "0");

        const blocked = await fetch(chapters);
        assert.equal(blocked.status, 429);
        assert.deepEqual(await blocked.json(), { error: "Too many requests" });
        assert.equal(blocked.headers.get("cache-control"), "no-store");
        assert.equal(blocked.headers.get("ratelimit-limit"), "2");
        assert.equal(blocked.headers.get("ratelimit-remaining"), "0");
        const retryAfter = Number(blocked.headers.get("retry-after"));
        assert.ok(Number.isInteger(retryAfter) && retryAfter >= 1 && retryAfter <= 60);
        assert.equal(blocked.headers.get("ratelimit-reset"), String(retryAfter));

        clock.t += retryAfter * 1000; // after Retry-After the next window has started
        assert.equal((await fetch(chapters)).status, 200);
    });
});

test("an invalid key is 401 and still counts in the IP shield, but not in the identity layer", async () => {
    await withLimitedApp({ limits: { ip: 3, anonymous: 1 } }, async ({ url }) => {
        const chapters = `${url}/api/v1/chapters`;
        const bad = { "x-api-key": "op_live_not-a-real-key-0000000000000000000000000" };
        assert.deepEqual(await statuses(chapters, 2, bad), [401, 401]);
        // the identity counter (anonymous: 1) was not touched by the 401s: this is the 3rd shield hit, still allowed
        assert.equal((await fetch(chapters)).status, 200);
        // 4th hit of the shield: blocked before the key is even looked at
        assert.deepEqual(await statuses(chapters, 1, bad), [429]);
    });
});

test("/ and /health do not count in the identity layer but do count in the IP shield", async () => {
    await withLimitedApp({ limits: { anonymous: 1, ip: 8 } }, async ({ url }) => {
        assert.deepEqual(await statuses(`${url}/`, 3), [200, 200, 200]);
        assert.deepEqual(await statuses(`${url}/health`, 3), [200, 200, 200]);
        assert.deepEqual(await statuses(`${url}/api/v1/chapters`, 1), [200]); // identity layer untouched so far (7th shield hit)
        assert.deepEqual(await statuses(`${url}/health`, 1), [200]); // 8th
        const blocked = await fetch(`${url}/`); // 9th: the shield cuts every route, / included
        assert.equal(blocked.status, 429);
        assert.equal((await fetch(`${url}/health`)).status, 429);
        assert.equal((await fetch(`${url}/not-a-route`)).status, 429);
    });
});

test("the login flow (/auth/github and its callback) is cut at its own limit, with its own counter", async () => {
    await withLimitedApp({ login: true, limits: { auth: 2, anonymous: 1 } }, async ({ url, names }) => {
        const login = `${url}/auth/github`;
        const get = (target) => fetch(target, { redirect: "manual" });
        assert.equal((await get(login)).status, 302);
        assert.notEqual((await get(`${url}/auth/github/callback`)).status, 429); // 2nd hit of the same counter: still allowed
        const blocked = await get(login);
        assert.equal(blocked.status, 429);
        assert.notEqual(blocked.headers.get("retry-after"), null);
        assert.equal((await get(`${url}/auth/github/callback`)).status, 429); // login and callback share the counter
        assert.ok(names.some((name) => name.startsWith("auth:ip:")));
        assert.equal(names.some((name) => name.startsWith("ip:")), false); // the API layer was not involved
    });
});

test("/auth/me and /auth/logout have no auth limit: reloading /auth/me far past RATE_LIMIT_AUTH is not a 429", async () => {
    await withLimitedApp({ login: true, limits: { auth: 2, ip: 1000 } }, async ({ url, names }) => {
        const { cookie } = await sessionFor(701);
        assert.deepEqual(await statuses(`${url}/auth/me`, 15, { cookie }), Array(15).fill(200));
        const logout = await fetch(`${url}/auth/logout`, { method: "POST", headers: { origin: APP_ORIGIN } });
        assert.notEqual(logout.status, 429);
        assert.equal(names.some((name) => name.startsWith("auth:ip:")), false);
        // the shield still counts them
        assert.ok(names.some((name) => name.startsWith("ip-shield:")));
    });
    await withLimitedApp({ login: true, limits: { ip: 3 } }, async ({ url }) => {
        const { cookie } = await sessionFor(702);
        assert.deepEqual(await statuses(`${url}/auth/me`, 4, { cookie }), [200, 200, 200, 429]);
    });
});

test("account actions are cut per user (account:<userId>), so two users behind the same IP have separate counters", async () => {
    await withLimitedApp({ login: true, limits: { auth: 2, ip: 1000 } }, async ({ url, names }) => {
        const one = await sessionFor(711);
        const two = await sessionFor(712);
        const create = (who) => fetch(`${url}/account/keys`, { method: "POST", headers: { cookie: who.cookie, origin: APP_ORIGIN, "content-type": "application/json" }, body: JSON.stringify({ name: "k" }) });
        assert.deepEqual([(await create(one)).status, (await create(one)).status], [201, 201]);
        const blocked = await create(one);
        assert.equal(blocked.status, 429);
        assert.notEqual(blocked.headers.get("retry-after"), null);
        assert.equal((await create(two)).status, 201); // same IP, other user
        assert.ok(names.includes(`account:${one.userId}`));
        assert.ok(names.includes(`account:${two.userId}`));
        assert.equal(names.some((name) => name.startsWith("auth:ip:")), false);

        // revoking a key and deleting the account go through the same user counter
        assert.equal((await fetch(`${url}/account/keys/6f1f4f0e-0000-4000-8000-000000000000`, { method: "DELETE", headers: { cookie: one.cookie, origin: APP_ORIGIN } })).status, 429);
        assert.equal((await fetch(`${url}/account`, { method: "DELETE", headers: { cookie: one.cookie, origin: APP_ORIGIN } })).status, 429);
        // listing keys is a read: no account limit
        assert.equal((await fetch(`${url}/account/keys`, { headers: { cookie: one.cookie } })).status, 200);
    });
});

test("account actions that fail before requireUser (no session, wrong origin) do not use the user counter", async () => {
    await withLimitedApp({ login: true, limits: { auth: 1, ip: 1000 } }, async ({ url, names }) => {
        const { cookie } = await sessionFor(721);
        const post = (headers) => fetch(`${url}/account/keys`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ name: "k" }) });
        assert.equal((await post({ origin: APP_ORIGIN })).status, 401); // no session
        assert.equal((await post({ cookie, origin: "https://evil.example" })).status, 403); // wrong origin
        assert.equal(names.some((name) => name.startsWith("account:")), false);
        assert.equal((await post({ cookie, origin: APP_ORIGIN })).status, 201); // the one allowed hit is still there
    });
});

test("the shield's 429 on /api/v1 carries CORS, so a page from another origin can read it and its Retry-After", async () => {
    await withLimitedApp({ limits: { ip: 1 } }, async ({ url }) => {
        const headers = { Origin: "https://example.com" };
        assert.equal((await fetch(`${url}/api/v1/chapters`, { headers })).status, 200);
        const blocked = await fetch(`${url}/api/v1/chapters`, { headers });
        assert.equal(blocked.status, 429);
        assert.equal(blocked.headers.get("access-control-allow-origin"), "*");
        assert.notEqual(blocked.headers.get("retry-after"), null);
        assert.deepEqual(await blocked.json(), { error: "Too many requests" });
        // /health too; /auth keeps no CORS on purpose
        const health = await fetch(`${url}/health`, { headers });
        assert.equal(health.status, 429);
        assert.equal(health.headers.get("access-control-allow-origin"), "*");
        const auth = await fetch(`${url}/auth/me`, { headers });
        assert.equal(auth.status, 429);
        assert.equal(auth.headers.get("access-control-allow-origin"), null);
    });
});

test("two IPv6 addresses of the same /64 share the shield counter; another /64 does not", async () => {
    // the client IP is the loopback of this machine, so the bucket is checked through the names sent to the store
    await withLimitedApp({}, async ({ url, names }) => {
        await fetch(`${url}/health`);
        assert.ok(names.every((name) => !name.includes("%")));
        assert.ok(names.some((name) => /^ip-shield:(\d+\.\d+\.\d+\.\d+|[0-9a-f:]+::\/64)$/.test(name)), names.join(","));
    });
    const store = createMemoryStore();
    const hit = (ip) => store.hit(`ip-shield:${ipBucket(ip)}`, 2, WINDOW);
    assert.equal((await hit("2001:db8:1:2::1")).remaining, 1);
    assert.equal((await hit("2001:db8:1:2:ffff:eeee:dddd:cccc")).remaining, 0); // same /64: same counter
    assert.equal((await hit("2001:db8:1:2::9")).allowed, false);
    assert.equal((await hit("2001:db8:1:3::1")).allowed, true); // another /64
    assert.equal((await hit("::ffff:9.9.9.9")).remaining, 1);
    assert.equal((await hit("9.9.9.9")).remaining, 0); // the mapped form and the plain one are the same client
});

test("a CORS preflight (OPTIONS) does not use the identity layer", async () => {
    await withLimitedApp({ limits: { anonymous: 2 } }, async ({ url, names }) => {
        const chapters = `${url}/api/v1/chapters`;
        for (let i = 0; i < 6; i++) {
            const res = await fetch(chapters, { method: "OPTIONS", headers: { Origin: "https://example.com", "Access-Control-Request-Method": "GET" } });
            assert.equal(res.status, 204);
        }
        assert.equal(names.some((name) => name.startsWith("ip:")), false);
        assert.deepEqual(await statuses(chapters, 3), [200, 200, 429]);
    });
});

test("names sent to the stores are ip-shield:/ip:/auth:ip:/key:<keyId> and never hold the API key or its hash", async () => {
    await withLimitedApp({ login: true }, async ({ url, names }) => {
        await fetch(`${url}/api/v1/chapters`, { headers: { "x-api-key": KEY_A } });
        await fetch(`${url}/api/v1/chapters`);
        await fetch(`${url}/auth/github`, { redirect: "manual" });
        await fetch(`${url}/health`);
        assert.ok(names.includes(`key:${KEY_A_ID}`));
        assert.ok(names.some((name) => name.startsWith("ip:")));
        assert.ok(names.some((name) => name.startsWith("auth:ip:")));
        assert.ok(names.some((name) => name.startsWith("ip-shield:")));
        const hash = hashApiKey(KEY_A, PEPPER);
        for (const name of names) {
            assert.ok(!name.includes(KEY_A), "the key is not in a name");
            assert.ok(!name.includes(hash), "the hash is not in a name");
            assert.ok(!name.includes(PEPPER));
        }
    });
});

test("trust proxy = 1: a client-written X-Forwarded-For does not change the counter; the IP added by the trusted proxy does", async () => {
    await withLimitedApp({ trustProxy: 1, limits: { ip: 2 } }, async ({ url }) => {
        const asClient = (spoofed, real) => ({ "X-Forwarded-For": `${spoofed}, ${real}` });
        // same real IP (the last one, added by the proxy), a different spoofed first value each time
        assert.deepEqual(await statuses(`${url}/`, 1, asClient("1.1.1.1", "9.9.9.9")), [200]);
        assert.deepEqual(await statuses(`${url}/`, 1, asClient("2.2.2.2", "9.9.9.9")), [200]);
        assert.deepEqual(await statuses(`${url}/`, 1, asClient("3.3.3.3", "9.9.9.9")), [429]);
        // another real client behind the same proxy has its own counter
        assert.deepEqual(await statuses(`${url}/`, 1, asClient("1.1.1.1", "8.8.8.8")), [200]);
    });
});

test("without trust proxy (unset, or `true`, which createApp ignores) X-Forwarded-For is ignored: the direct IP counts", async () => {
    for (const trustProxy of [undefined, false, true]) {
        await withLimitedApp({ trustProxy, limits: { ip: 2 } }, async ({ url }) => {
            const spoof = (value) => ({ "X-Forwarded-For": value });
            assert.deepEqual(await statuses(`${url}/`, 1, spoof("1.1.1.1")), [200]);
            assert.deepEqual(await statuses(`${url}/`, 1, spoof("2.2.2.2")), [200]);
            assert.deepEqual(await statuses(`${url}/`, 1, spoof("3.3.3.3")), [429], `trustProxy=${trustProxy}`);
        });
    }
});

test("/health shows the state of Redis right now (ready or not, circuit open), not which store answered the last request", async () => {
    const state = { ready: false, failing: false };
    const primary = { hit: async (name, limit) => {
        if (state.failing) throw new Error("down");
        return { allowed: true, limit, remaining: limit, resetSeconds: 1 };
    } };
    const store = createFallbackStore({ primary, fallback: createMemoryStore(), isPrimaryReady: () => state.ready, logger: { warn: () => {} } });
    const app = createApp({
        ...repositories(dataFile),
        imageService: {},
        authConfig,
        apiKeysRepository: memoryAuth.apiKeysRepository,
        rateLimitStore: store,
        rateLimits: { ip: 1000, anonymous: 1000, apiKey: 1000, auth: 1000 },
    });
    const srv = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
    try {
        const mode = async () => (await (await fetch(`http://localhost:${srv.address().port}/health`)).json()).rateLimit;
        assert.equal(await mode(), "memory"); // client not ready (and no request has reached the identity layer)
        state.ready = true;
        assert.equal(await mode(), "redis"); // ready: shown at once, no identity-layer request needed
        state.failing = true;
        await fetch(`http://localhost:${srv.address().port}/api/v1/chapters`); // Redis fails: the circuit opens
        assert.equal(await mode(), "memory");
        state.ready = false;
        state.failing = false;
        assert.equal(await mode(), "memory");
    } finally {
        srv.close();
    }
});
