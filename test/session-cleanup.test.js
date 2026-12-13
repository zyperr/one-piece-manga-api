import { test } from "node:test";
import assert from "node:assert/strict";
import { startSessionCleanup, SESSION_CLEANUP_INTERVAL_MS } from "../src/utils/sessionCleanup.js";
import { createMemoryAuthRepositories } from "./helpers/memoryAuthRepositories.js";

const silent = () => {
    const lines = [];
    return { lines, log: (text) => lines.push(text), warn: (text) => lines.push(text) };
};
const tick = () => new Promise((resolve) => setTimeout(resolve, 20));

test("memory sessions repository: deleteExpired removes only the expired ones, of every user, and counts them", async () => {
    const { usersRepository, sessionsRepository, sessions } = createMemoryAuthRepositories();
    const one = await usersRepository.upsertFromGithub({ githubId: 1, login: "one", avatarUrl: null, role: "user" });
    const two = await usersRepository.upsertFromGithub({ githubId: 2, login: "two", avatarUrl: null, role: "user" });
    const at = new Date("2026-01-01T00:00:00Z");
    const hour = 3_600_000;
    await sessionsRepository.create({ idHash: "valid", userId: one.id, expiresAt: new Date(at.getTime() + hour) });
    await sessionsRepository.create({ idHash: "old-1", userId: one.id, expiresAt: new Date(at.getTime() - hour) });
    await sessionsRepository.create({ idHash: "old-2", userId: two.id, expiresAt: at }); // expires exactly now: expired
    assert.equal(await sessionsRepository.deleteExpired(at), 2);
    assert.deepEqual([...sessions.keys()], ["valid"]);
    assert.equal(await sessionsRepository.deleteExpired(at), 0);
});

test("startSessionCleanup: runs once at the start, then every interval, until stopped", async () => {
    const calls = [];
    const sessionsRepository = { deleteExpired: async (at) => { calls.push(at); return 3; } };
    const logger = silent();
    const fixed = new Date("2026-02-02T00:00:00Z");
    const stop = startSessionCleanup({ sessionsRepository, intervalMs: 30, now: () => fixed, logger });
    await tick();
    assert.equal(calls.length, 1); // the run at the start
    assert.equal(calls[0], fixed);
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.ok(calls.length >= 2, `it should have run again (${calls.length})`);
    stop();
    const stopped = calls.length;
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(calls.length, stopped);
    assert.ok(logger.lines.every((line) => line === "Expired sessions removed: 3"));
});

test("startSessionCleanup: a failing repository is logged with the error code only and does not throw or stop the timer", async () => {
    let attempts = 0;
    const sessionsRepository = {
        deleteExpired: async () => {
            attempts += 1;
            throw Object.assign(new Error("connect ECONNREFUSED postgres://app:topsecret@db.example/db"), { code: "ECONNREFUSED" });
        },
    };
    const logger = silent();
    const stop = startSessionCleanup({ sessionsRepository, intervalMs: 30, logger });
    await new Promise((resolve) => setTimeout(resolve, 120));
    stop();
    assert.ok(attempts >= 2);
    assert.ok(logger.lines.every((line) => line === "Could not remove the expired sessions [ECONNREFUSED]"));
    assert.ok(!logger.lines.join("\n").includes("topsecret"));
});

test("the timer is unref'd (it does not keep the process alive) and the default interval is 6 hours", () => {
    assert.equal(SESSION_CLEANUP_INTERVAL_MS, 6 * 60 * 60 * 1000);
    const created = [];
    const realSetInterval = globalThis.setInterval;
    globalThis.setInterval = (...args) => { const timer = realSetInterval(...args); created.push(timer); return timer; };
    try {
        const stop = startSessionCleanup({ sessionsRepository: { deleteExpired: async () => 0 }, logger: silent() });
        stop();
    } finally {
        globalThis.setInterval = realSetInterval;
    }
    assert.equal(created.length, 1);
    assert.equal(created[0].hasRef(), false);
});
