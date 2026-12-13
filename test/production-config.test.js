import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import http from "node:http";
import { buildAuthConfig, buildRateLimitConfig, parseTrustProxy, checkProductionConfig, listenMessage } from "../src/config/env.js";
import { createShutdown, registerShutdown } from "../src/utils/shutdown.js";

// Fake values: nothing real
const FULL_ENV = {
    NODE_ENV: "production",
    DATABASE_URL: "postgres://app:fake@db.example/db",
    REDIS_URL: "rediss://default:fake@redis.example:6379",
    TRUST_PROXY: "1",
    GITHUB_CLIENT_ID: "id",
    GITHUB_CLIENT_SECRET: "secret-value",
    GITHUB_CALLBACK_URL: "https://api.example/auth/github/callback",
    APP_ORIGIN: "https://api.example",
};
// The same shape as `config` in env.js, built from an env-like object
const configFrom = (env) => ({
    port: 8080,
    databaseUrl: env.DATABASE_URL || "",
    auth: buildAuthConfig(env),
    rateLimit: buildRateLimitConfig(env),
    trustProxy: parseTrustProxy(env.TRUST_PROXY),
});
const check = (overrides = {}) => {
    const env = { ...FULL_ENV, ...overrides };
    for (const key of Object.keys(env)) if (env[key] === undefined) delete env[key];
    return checkProductionConfig(configFrom(env), env);
};

test("checkProductionConfig: a complete production config has no errors and no warnings", () => {
    assert.deepEqual(check(), { errors: [], warnings: [] });
});

test("checkProductionConfig: outside production nothing is checked", () => {
    const env = {};
    assert.deepEqual(checkProductionConfig(configFrom(env), env), { errors: [], warnings: [] });
    const dev = { NODE_ENV: "development", APP_ORIGIN: "http://localhost:8080", GITHUB_CLIENT_ID: "a", GITHUB_CLIENT_SECRET: "b", GITHUB_CALLBACK_URL: "c", DATABASE_MIGRATION_URL: "x" };
    assert.deepEqual(checkProductionConfig(configFrom(dev), dev), { errors: [], warnings: [] });
});

test("checkProductionConfig: login enabled with an APP_ORIGIN that is not https is an error", () => {
    const { errors } = check({ APP_ORIGIN: "http://api.example" });
    assert.equal(errors.length, 1);
    assert.match(errors[0], /APP_ORIGIN/);
});

test("checkProductionConfig: without login the APP_ORIGIN is not checked", () => {
    const { errors } = check({ APP_ORIGIN: "http://api.example", GITHUB_CLIENT_ID: undefined });
    assert.deepEqual(errors, []);
});

test("checkProductionConfig: a missing DATABASE_URL is an error", () => {
    const { errors } = check({ DATABASE_URL: undefined });
    assert.equal(errors.length, 1);
    assert.match(errors[0], /DATABASE_URL/);
});

test("checkProductionConfig: a missing REDIS_URL or TRUST_PROXY is only a warning (an invalid TRUST_PROXY counts as missing)", () => {
    const noRedis = check({ REDIS_URL: undefined });
    assert.deepEqual(noRedis.errors, []);
    assert.match(noRedis.warnings.join(), /REDIS_URL/);
    for (const value of [undefined, "", "true", "0"]) {
        const result = check({ TRUST_PROXY: value });
        assert.deepEqual(result.errors, [], String(value));
        assert.match(result.warnings.join(), /TRUST_PROXY/, String(value));
    }
});

test("checkProductionConfig: DATABASE_MIGRATION_URL in the web service is a warning", () => {
    const { errors, warnings } = check({ DATABASE_MIGRATION_URL: "postgres://owner:fake@db.example/db" });
    assert.deepEqual(errors, []);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /DATABASE_MIGRATION_URL/);
});

test("checkProductionConfig: every case at once, and no message holds a value of the environment", () => {
    const env = { NODE_ENV: "production", DATABASE_MIGRATION_URL: "postgres://owner:s3cr3t-pass@db.example/db", GITHUB_CLIENT_ID: "a", GITHUB_CLIENT_SECRET: "s3cr3t-client", GITHUB_CALLBACK_URL: "http://x/cb", APP_ORIGIN: "http://insecure.example" };
    const { errors, warnings } = checkProductionConfig(configFrom(env), env);
    assert.equal(errors.length, 2);
    assert.equal(warnings.length, 3);
    const text = [...errors, ...warnings].join("\n");
    for (const secret of ["s3cr3t-pass", "s3cr3t-client", "insecure.example", "owner:"]) assert.ok(!text.includes(secret), secret);
});

test("listenMessage shows the port and never says localhost when APP_ORIGIN is set", () => {
    assert.equal(listenMessage({ port: 10000, auth: { appOrigin: "https://api.example" } }), "One Piece API listening on port 10000 (https://api.example)");
    assert.match(listenMessage({ port: 8080, auth: { appOrigin: "" } }), /port 8080 \(http:\/\/localhost:8080\)/);
    assert.ok(!listenMessage({ port: 1, auth: { appOrigin: "https://api.example" } }).includes("localhost"));
});

// ---------- shutdown ----------

const quietLogger = () => ({ log() {}, warn() {} });

test("shutdown: stops accepting, waits for the request in flight, runs the closers in order and exits with 0", async () => {
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const server = http.createServer(async (req, res) => { await gate; res.end("done"); });
    await new Promise((resolve) => server.listen(0, resolve));
    const port = server.address().port;
    const calls = [];
    const exit = (code) => calls.push(`exit ${code}`);
    const shutdown = createShutdown({ server, timeoutMs: 5000, exit, logger: quietLogger(), closers: [async () => calls.push("pool"), async () => calls.push("redis")] });

    const inFlight = fetch(`http://localhost:${port}/`).then((res) => res.text());
    await new Promise((resolve) => setTimeout(resolve, 50));
    const closing = shutdown("SIGTERM");
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.deepEqual(calls, []); // still waiting for the request
    await assert.rejects(fetch(`http://localhost:${port}/`)); // no new connections
    release();
    assert.equal(await inFlight, "done"); // the one in flight was answered
    await closing;
    assert.deepEqual(calls, ["pool", "redis", "exit 0"]);
});

test("shutdown: after the timeout the open connections are dropped and it still closes the resources and exits with 0", async () => {
    const server = http.createServer(() => { /* never answers */ });
    await new Promise((resolve) => server.listen(0, resolve));
    const calls = [];
    const shutdown = createShutdown({ server, timeoutMs: 100, exit: (code) => calls.push(`exit ${code}`), logger: quietLogger(), closers: [() => calls.push("pool")] });
    const hanging = fetch(`http://localhost:${server.address().port}/`).catch(() => "dropped");
    await new Promise((resolve) => setTimeout(resolve, 50));
    await shutdown("SIGINT");
    assert.equal(await hanging, "dropped");
    assert.deepEqual(calls, ["pool", "exit 0"]);
});

test("shutdown: a closer that fails does not stop the others, and the log never carries its error text", async () => {
    const server = http.createServer();
    await new Promise((resolve) => server.listen(0, resolve));
    const calls = [];
    const logged = [];
    const logger = { log: (text) => logged.push(text), warn: (text) => logged.push(text) };
    const shutdown = createShutdown({ server, exit: (code) => calls.push(`exit ${code}`), logger, closers: [() => { throw new Error("postgres://user:topsecret@host"); }, () => calls.push("redis")] });
    await shutdown("SIGTERM");
    assert.deepEqual(calls, ["redis", "exit 0"]);
    assert.ok(!logged.join("\n").includes("topsecret"));
});

test("shutdown: a second signal while closing does nothing", async () => {
    const server = http.createServer();
    await new Promise((resolve) => server.listen(0, resolve));
    const calls = [];
    const shutdown = createShutdown({ server, exit: (code) => calls.push(`exit ${code}`), logger: quietLogger(), closers: [() => calls.push("pool")] });
    await Promise.all([shutdown("SIGTERM"), shutdown("SIGINT")]);
    assert.deepEqual(calls, ["pool", "exit 0"]);
});

test("registerShutdown listens to SIGTERM and SIGINT", () => {
    const fake = new EventEmitter();
    const received = [];
    registerShutdown((signal) => received.push(signal), fake);
    fake.emit("SIGTERM");
    fake.emit("SIGINT");
    assert.deepEqual(received, ["SIGTERM", "SIGINT"]);
});
