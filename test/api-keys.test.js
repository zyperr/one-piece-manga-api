import { test } from "node:test";
import assert from "node:assert/strict";
import { generateApiKey, hashApiKey, isWellFormedApiKey } from "../src/utils/apiKeys.js";
import { buildAuthConfig } from "../src/config/env.js";
import { createMemoryAuthRepositories } from "./helpers/memoryAuthRepositories.js";

// Fake pepper: nothing real
const PEPPER = "test-pepper-for-the-key-tests-0123456789";

test("generateApiKey: op_live_ + 43 base64url characters, and the prefix is op_live_ + the first 6 random characters", () => {
    const { key, prefix } = generateApiKey();
    assert.match(key, /^op_live_[A-Za-z0-9_-]{43}$/);
    assert.equal(key.length, 51);
    assert.equal(prefix.length, "op_live_".length + 6);
    assert.equal(prefix, key.slice(0, "op_live_".length + 6));
    assert.ok(isWellFormedApiKey(key));
});

test("two generated keys are different", () => {
    const keys = new Set(Array.from({ length: 20 }, () => generateApiKey().key));
    assert.equal(keys.size, 20);
});

test("hashApiKey: HMAC-SHA256 in hex; same key and pepper give the same hash, another pepper another hash, and it is not the key", () => {
    const { key } = generateApiKey();
    const hash = hashApiKey(key, PEPPER);
    assert.match(hash, /^[0-9a-f]{64}$/);
    assert.equal(hashApiKey(key, PEPPER), hash);
    assert.notEqual(hashApiKey(key, `${PEPPER}-other`), hash);
    assert.notEqual(hashApiKey(generateApiKey().key, PEPPER), hash);
    assert.ok(!hash.includes(key));
});

test("isWellFormedApiKey rejects wrong length, prefix, characters and non-strings", () => {
    const random = "A".repeat(43);
    assert.equal(isWellFormedApiKey(`op_live_${random}`), true);
    assert.equal(isWellFormedApiKey(`op_live_${random}A`), false); // too long
    assert.equal(isWellFormedApiKey(`op_live_${random.slice(1)}`), false); // too short
    assert.equal(isWellFormedApiKey(`op_test_${random}`), false); // prefix
    assert.equal(isWellFormedApiKey(`OP_LIVE_${random}`), false);
    assert.equal(isWellFormedApiKey(` op_live_${random}`), false);
    assert.equal(isWellFormedApiKey(`op_live_${random.slice(1)}+`), false); // not base64url
    assert.equal(isWellFormedApiKey(`op_live_${random.slice(1)}\n`), false); // $ must not accept a trailing newline
    assert.equal(isWellFormedApiKey(""), false);
    assert.equal(isWellFormedApiKey(undefined), false);
    assert.equal(isWellFormedApiKey(["op_live_" + random]), false);
});

test("buildAuthConfig reads API_KEY_PEPPER (empty when missing)", () => {
    assert.equal(buildAuthConfig({ API_KEY_PEPPER: PEPPER }).apiKeyPepper, PEPPER);
    assert.equal(buildAuthConfig({}).apiKeyPepper, "");
});

// The in-memory repositories are what the other tests rely on: their rules must be the documented ones
test("memory API keys repository: limit (also with simultaneous creations), revoke rules, active lookup and cascade", async () => {
    const { usersRepository, apiKeysRepository, apiKeys } = createMemoryAuthRepositories();
    const owner = await usersRepository.upsertFromGithub({ githubId: 1, login: "owner", avatarUrl: null, role: "user" });
    const other = await usersRepository.upsertFromGithub({ githubId: 2, login: "other", avatarUrl: null, role: "user" });
    const create = (n) => apiKeysRepository.createWithLimit({ userId: owner.id, name: `k${n}`, prefix: "op_live_abcdef", keyHash: `hash-${n}` }, 2);

    const results = await Promise.all([1, 2, 3, 4].map(create));
    assert.equal(results.filter(Boolean).length, 2);
    assert.equal(await apiKeysRepository.createWithLimit({ userId: "missing", name: "x", prefix: "p", keyHash: "h" }, 2), null);

    const [first] = results.filter(Boolean);
    assert.deepEqual(Object.keys(first).sort(), ["createdAt", "id", "name", "prefix"]);
    assert.equal(await apiKeysRepository.revoke(first.id, other.id), false); // not theirs
    assert.equal(await apiKeysRepository.revoke(first.id, owner.id), true);
    assert.equal(await apiKeysRepository.revoke(first.id, owner.id), false); // already revoked
    assert.equal((await apiKeysRepository.listActive(owner.id)).length, 1);
    assert.equal(await apiKeysRepository.findActiveByHash(`hash-${first.name.slice(1)}`), undefined);
    assert.ok(await create(5)); // revoking freed a place

    const active = [...apiKeys.values()].find((key) => !key.revokedAt);
    const found = await apiKeysRepository.findActiveByHash(active.keyHash);
    assert.deepEqual(found, { keyId: active.id, userId: owner.id, role: "user", lastUsedAt: null });
    const when = new Date();
    await apiKeysRepository.touchLastUsed(active.id, when);
    assert.equal((await apiKeysRepository.findActiveByHash(active.keyHash)).lastUsedAt, when);

    await usersRepository.deleteById(owner.id);
    assert.equal(apiKeys.size, 0);
});

test("memory syncRoles: promotes the listed ids, demotes the rest, counts only real changes", async () => {
    const { usersRepository } = createMemoryAuthRepositories();
    const a = await usersRepository.upsertFromGithub({ githubId: 1, login: "a", avatarUrl: null, role: "admin" });
    const b = await usersRepository.upsertFromGithub({ githubId: 2, login: "b", avatarUrl: null, role: "user" });
    assert.equal(await usersRepository.syncRoles([2]), 2);
    assert.equal(await usersRepository.syncRoles([2]), 0);
    assert.equal((await usersRepository.findById(a.id)).role, "user");
    assert.equal((await usersRepository.findById(b.id)).role, "admin");
    assert.equal(await usersRepository.syncRoles([]), 1);
    assert.equal((await usersRepository.findById(b.id)).role, "user");
});
