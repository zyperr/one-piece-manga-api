import { rowToUser } from "../../db/rows.js";

// PostgreSQL implementation of the sessions repository. Only the SHA-256 of the identifier is stored.
export function createSessionsRepository(db) {
    return {
        async create({ idHash, userId, expiresAt }) {
            await db.insertInto("sessions").values({ id_hash: idHash, user_id: userId, expires_at: expiresAt }).execute();
        },

        // The session (with its user) when it exists and has not expired; undefined otherwise
        async findValid(idHash) {
            const row = await db
                .selectFrom("sessions")
                .innerJoin("users", "users.id", "sessions.user_id")
                .select(["users.id", "users.login", "users.avatar_url", "users.role"])
                .where("sessions.id_hash", "=", idHash)
                .where("sessions.expires_at", ">", new Date())
                .executeTakeFirst();
            return row ? { user: rowToUser(row) } : undefined;
        },

        async delete(idHash) {
            await db.deleteFrom("sessions").where("id_hash", "=", idHash).execute();
        },

        // Housekeeping for the whole table (run at startup and every few hours): how many rows were removed
        async deleteExpired(now) {
            const result = await db.deleteFrom("sessions").where("expires_at", "<=", now).executeTakeFirst();
            return Number(result.numDeletedRows);
        },

        async deleteExpiredForUser(userId) {
            await db.deleteFrom("sessions").where("user_id", "=", userId).where("expires_at", "<=", new Date()).execute();
        },
    };
}
