import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { buildPoolConfig, createPool, createDb, CONNECTION_TIMEOUT_MS, IDLE_TIMEOUT_MS } from "../src/db/connection.js";
import { createClient } from "redis";

const require = createRequire(import.meta.url);

test("buildPoolConfig: limits, connect timeout for a database that wakes up, idle timeout", () => {
    const config = buildPoolConfig("postgres://app:fake@db.example/db?sslmode=verify-full");
    assert.equal(config.max, 10);
    assert.equal(config.statement_timeout, 5000);
    assert.equal(config.connectionTimeoutMillis, CONNECTION_TIMEOUT_MS);
    assert.equal(config.idleTimeoutMillis, IDLE_TIMEOUT_MS);
    assert.ok(CONNECTION_TIMEOUT_MS >= 10_000);
    assert.ok(!("ssl" in config), "TLS comes from the URL, never from an option that skips verification");
});

test("createPool: opens no connection, and an idle error is logged with a fixed text instead of crashing the process", async () => {
    const warnings = [];
    const pool = createPool("postgres://app:topsecret@127.0.0.1:1/db", { logger: { warn: (text) => warnings.push(text) } });
    assert.equal(pool.totalCount, 0);
    assert.equal(pool.listenerCount("error"), 1);
    pool.emit("error", new Error("connection to postgres://app:topsecret@127.0.0.1:1/db lost")); // would throw without a listener
    assert.equal(warnings.length, 1);
    assert.ok(!warnings[0].includes("topsecret"));
    await pool.end();
    await createDb("postgres://app:fake@127.0.0.1:1/db").destroy(); // the Kysely wrapper builds on it and also opens nothing
});

// What the installed pg does with the sslmode of a URL (read from pg-connection-string, checked here so an upgrade shows up)
test("pg: sslmode=require and verify-full turn TLS on WITH certificate verification; no-verify is the only one that skips it", () => {
    const ConnectionParameters = require("pg/lib/connection-parameters.js");
    const ssl = (mode) => new ConnectionParameters({ connectionString: `postgres://u:p@h.example/db${mode ? `?sslmode=${mode}` : ""}` }).ssl;
    for (const mode of ["require", "verify-full"]) {
        const value = ssl(mode);
        assert.equal(typeof value, "object", mode);
        assert.notEqual(value.rejectUnauthorized, false, mode); // Node verifies by default
    }
    assert.equal(ssl(undefined), false); // no sslmode: no TLS (local development)
    assert.equal(ssl("no-verify").rejectUnauthorized, false); // the one the guide never recommends
});

test("redis: a rediss:// URL turns TLS on by itself, redis:// does not, and our socket options (timeouts) do not turn it off", () => {
    const tlsOf = (url, socket) => createClient({ url, socket }).options?.socket?.tls;
    assert.equal(tlsOf("rediss://default:fake@redis.example:6379"), true);
    assert.equal(tlsOf("redis://localhost:6379"), false);
    assert.equal(tlsOf("rediss://default:fake@redis.example:6379", { connectTimeout: 2000 }), true); // our socket options keep it
});
