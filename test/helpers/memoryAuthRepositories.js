import { randomUUID } from "node:crypto";

// In-memory users and sessions repositories with the same interface as the Postgres ones (for tests, no database).
// `now` is injectable so a test can move the clock. `sessions`/`users` are exposed to inspect what was stored.
export function createMemoryAuthRepositories({ now = () => new Date() } = {}) {
    const users = new Map(); // id -> { id, githubId, login, avatarUrl, role }
    const sessions = new Map(); // idHash -> { idHash, userId, expiresAt }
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

        // cascade, like ON DELETE CASCADE
        async deleteById(id) {
            users.delete(id);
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

        async deleteExpiredForUser(userId) {
            for (const [idHash, session] of sessions) {
                if (session.userId === userId && session.expiresAt <= now()) sessions.delete(idHash);
            }
        },
    };

    return { usersRepository, sessionsRepository, users, sessions };
}
