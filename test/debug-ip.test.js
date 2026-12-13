import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";
import { buildAuthConfig, parseDebugIp } from "../src/config/env.js";
import { createMemoryAuthRepositories, createTestApiKey } from "./helpers/memoryAuthRepositories.js";
import { HIGH_LIMITS } from "./helpers/rateLimits.js";

// Fake values: nothing real
const PEPPER = "test-pepper-for-the-debug-ip-tests-0123456789";
const authConfig = buildAuthConfig({
    GITHUB_CLIENT_ID: "test-client-id",
    GITHUB_CLIENT_SECRET: "test-client-secret-value",
    GITHUB_CALLBACK_URL: "http://localhost:8080/auth/github/callback",
    APP_ORIGIN: "http://localhost:8080",
    API_KEY_PEPPER: PEPPER,
});
const memory = createMemoryAuthRepositories();
const admin = await createTestApiKey(memory, PEPPER, { githubId: 1, role: "admin" });
const regular = await createTestApiKey(memory, PEPPER, { githubId: 2, role: "user" });

const servers = [];
after(() => { for (const srv of servers) srv.close(); });

async function listen(overrides = {}) {
    const app = createApp({
        rateLimits: HIGH_LIMITS,
        authConfig,
        usersRepository: memory.usersRepository,
        sessionsRepository: memory.sessionsRepository,
        apiKeysRepository: memory.apiKeysRepository,
        githubClient: {},
        ...overrides,
    });
    const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
    servers.push(server);
    return { app, base: `http://localhost:${server.address().port}` };
}

test("without DEBUG_IP the route does not exist (plain 404, even for an admin)", async () => {
    const { base } = await listen();
    assert.equal((await fetch(`${base}/debug/ip`)).status, 404);
    assert.equal((await fetch(`${base}/debug/ip`, { headers: { "x-api-key": admin.key } })).status, 404);
    // the app only turns it on with a real `true`
    const off = await listen({ debugIp: false });
    assert.equal((await fetch(`${off.base}/debug/ip`)).status, 404);
});

test("DEBUG_IP=1: no key is 401, a malformed or unknown key is 401, a non-admin key is 403", async () => {
    const { base } = await listen({ debugIp: true });
    assert.equal((await fetch(`${base}/debug/ip`)).status, 401);
    assert.equal((await fetch(`${base}/debug/ip`, { headers: { "x-api-key": "nope" } })).status, 401);
    assert.equal((await fetch(`${base}/debug/ip`, { headers: { "x-api-key": regular.key } })).status, 403);
});

test("DEBUG_IP=1: an admin gets the five fields with no-store, and no CORS", async () => {
    const { base } = await listen({ debugIp: true });
    const res = await fetch(`${base}/debug/ip`, { headers: { "x-api-key": admin.key, origin: "https://other.example" } });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.equal(res.headers.get("access-control-allow-origin"), null);
    const body = await res.json();
    assert.deepEqual(Object.keys(body).sort(), ["ips", "ip", "remoteAddress", "trustProxy", "xForwardedFor"].sort());
    assert.equal(body.xForwardedFor, null);
    assert.equal(body.trustProxy, false);
    assert.deepEqual(body.ips, []);
    assert.equal(body.ip, body.remoteAddress);
});

test("DEBUG_IP=1 without a trusted proxy: a forged X-Forwarded-For does not change ip", async () => {
    const { base } = await listen({ debugIp: true });
    const res = await fetch(`${base}/debug/ip`, { headers: { "x-api-key": admin.key, "x-forwarded-for": "1.1.1.1, 2.2.2.2" } });
    const body = await res.json();
    assert.equal(body.xForwardedFor, "1.1.1.1, 2.2.2.2");
    assert.equal(body.ip, body.remoteAddress);
});

test("DEBUG_IP=1 with trustProxy 2: ip is the one Express picks after skipping two proxies", async () => {
    const { base } = await listen({ debugIp: true, trustProxy: 2 });
    const res = await fetch(`${base}/debug/ip`, { headers: { "x-api-key": admin.key, "x-forwarded-for": "1.1.1.1, 2.2.2.2" } });
    const body = await res.json();
    // addresses from the right: socket (proxy 1, local), 2.2.2.2 (proxy 2) -> the client is 1.1.1.1
    assert.equal(body.ip, "1.1.1.1");
    assert.deepEqual(body.ips, ["1.1.1.1", "2.2.2.2"]);
    assert.equal(body.trustProxy, 2);
    assert.equal(body.xForwardedFor, "1.1.1.1, 2.2.2.2");
    // one more fake hop on the left does not change the answer
    const forged = await (await fetch(`${base}/debug/ip`, { headers: { "x-api-key": admin.key, "x-forwarded-for": "9.9.9.9, 1.1.1.1, 2.2.2.2" } })).json();
    assert.equal(forged.ip, "1.1.1.1");
});

test("DEBUG_IP=1: the route goes through the rate limit like any other", async () => {
    const { base } = await listen({ debugIp: true, rateLimits: { ...HIGH_LIMITS, apiKey: 2 } });
    const statuses = [];
    for (let n = 0; n < 4; n += 1) statuses.push((await fetch(`${base}/debug/ip`, { headers: { "x-api-key": admin.key } })).status);
    assert.deepEqual(statuses, [200, 200, 429, 429]);
});

test("parseDebugIp: only the exact value 1 turns it on", () => {
    assert.equal(parseDebugIp("1"), true);
    for (const value of [undefined, "", "0", "true", "yes", " 1", "11"]) assert.equal(parseDebugIp(value), false, String(value));
});
