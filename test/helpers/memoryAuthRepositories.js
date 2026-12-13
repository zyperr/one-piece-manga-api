import { randomUUID } from "node:crypto";
import { generateApiKey, hashApiKey } from "../../src/utils/apiKeys.js";

// In-memory users, sessions and API keys repositories with the same interface as the Postgres ones (for tests, no database).
// `now` is injectable so a test can move the clock. `sessions`/`users` are exposed to inspect what was stored.
export function createMemoryAuthRepositories({ now = () => new Date() } = {}) {
    const users = new Map(); // id -> { id, githubId, login, avatarUrl, role }
    const sessions = new Map(); // idHash -> { idHash, userId, expiresAt }
    const apiKeys = new Map(); // id -> { id, userId, name, prefix, keyHash, createdAt, lastUsedAt, revokedAt }
    const publicUser = (user) => ({ id: user.id, login: user.login, avatarUrl: user.avatarUrl, role: user.role });

    const usersRepository = {
        async upsertFromGithub({ githubId, login, avatarUrl, role }) {
            const existing = [...users.values()].find((user) => user.githubId === githubId);
            const user = existing ?? { id: randomUUID(), githubId };
            Object.assign(user, { login, avatarUrl: avatarUrl ?? null, role });
            users.set(user.id, user);
            return publicUser(user);
        },

        async findById(id) {
            const user = users.get(id);
            return user ? publicUser(user) : undefined;
        },

        // same rule as the Postgres one: admin for the ids in the list, user for the rest; returns how many changed
        async syncRoles(adminGithubIds) {
            let changed = 0;
            for (const user of users.values()) {
                const role = adminGithubIds.includes(user.githubId) ? "admin" : "user";
                if (user.role === role) continue;
                user.role = role;
                changed += 1;
            }
            return changed;
        },

        // cascade, like ON DELETE CASCADE
        async deleteById(id) {
            users.delete(id);
            for (const [keyId, key] of apiKeys) {
                if (key.userId === id) apiKeys.delete(keyId);
            }
            for (const [idHash, session] of sessions) {
                if (session.userId === id) sessions.delete(idHash);
            }
        },
    };

    const sessionsRepository = {
        async create({ idHash, userId, expiresAt }) {
            sessions.set(idHash, { idHash, userId, expiresAt });
        },

        async findValid(idHash) {
            const session = sessions.get(idHash);
            if (!session || session.expiresAt <= now()) return undefined;
            const user = users.get(session.userId);
            return user ? { user: publicUser(user) } : undefined;
        },

        async delete(idHash) {
            sessions.delete(idHash);
        },

        async deleteExpired(at) {
            let removed = 0;
            for (const [idHash, session] of sessions) {
                if (session.expiresAt > at) continue;
                sessions.delete(idHash);
                removed += 1;
            }
            return removed;
        },

        async deleteExpiredForUser(userId) {
            for (const [idHash, session] of sessions) {
                if (session.userId === userId && session.expiresAt <= now()) sessions.delete(idHash);
            }
        },
    };

    const apiKeysRepository = {
        // no await between the count and the insert: atomic, like the locked transaction of the Postgres version
        async createWithLimit({ userId, name, prefix, keyHash }, limit) {
            if (!users.has(userId)) return null;
            const active = [...apiKeys.values()].filter((key) => key.userId === userId && !key.revokedAt);
            if (active.length >= limit) return null;
            const key = { id: randomUUID(), userId, name, prefix, keyHash, createdAt: now(), lastUsedAt: null, revokedAt: null };
            apiKeys.set(key.id, key);
            return { id: key.id, name, prefix, createdAt: key.createdAt };
        },

        async listActive(userId) {
            return [...apiKeys.values()]
                .filter((key) => key.userId === userId && !key.revokedAt)
                .reverse()
                .sort((a, b) => b.createdAt - a.createdAt)
                .map((key) => ({ id: key.id, name: key.name, prefix: key.prefix, createdAt: key.createdAt, lastUsedAt: key.lastUsedAt }));
        },

        async revoke(id, userId) {
            const key = apiKeys.get(id);
            if (!key || key.userId !== userId || key.revokedAt) return false;
            key.revokedAt = now();
            return true;
        },

        async findActiveByHash(keyHash) {
            const key = [...apiKeys.values()].find((item) => item.keyHash === keyHash && !item.revokedAt);
            const user = key && users.get(key.userId);
            return user ? { keyId: key.id, userId: user.id, role: user.role, lastUsedAt: key.lastUsedAt } : undefined;
        },

        async touchLastUsed(id, date) {
            const key = apiKeys.get(id);
            if (key) key.lastUsedAt = date;
        },
    };

    return { usersRepository, sessionsRepository, apiKeysRepository, users, sessions, apiKeys };
}

// A user and an active API key for them, straight in the repositories (no HTTP). Returns the full key, user and key id.
export async function createTestApiKey(memory, pepper, { githubId, login = `user-${githubId}`, role = "user", name = "test key" }) {
    const user = await memory.usersRepository.upsertFromGithub({ githubId, login, avatarUrl: null, role });
    const { key, prefix } = generateApiKey();
    const created = await memory.apiKeysRepository.createWithLimit({ userId: user.id, name, prefix, keyHash: hashApiKey(key, pepper) }, 5);
    return { key, user, keyId: created.id };
}
