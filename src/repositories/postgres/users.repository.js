import { randomUUID } from "node:crypto";
import { rowToUser } from "../../db/rows.js";

// PostgreSQL implementation of the users repository (only what GitHub gives us: no email, no tokens).
export function createUsersRepository(db) {
    return {
        // Creates the user the first time and refreshes login, avatar, role and last login on the next ones
        async upsertFromGithub({ githubId, login, avatarUrl, role }) {
            const now = new Date();
            const row = await db
                .insertInto("users")
                .values({ id: randomUUID(), github_id: githubId, login, avatar_url: avatarUrl ?? null, role, last_login_at: now })
                .onConflict((oc) => oc.column("github_id").doUpdateSet({ login, avatar_url: avatarUrl ?? null, role, last_login_at: now }))
                .returningAll()
                .executeTakeFirstOrThrow();
            return rowToUser(row);
        },

        async findById(id) {
            const row = await db.selectFrom("users").selectAll().where("id", "=", id).executeTakeFirst();
            return row ? rowToUser(row) : undefined;
        },

        // The sessions of the user go with it (ON DELETE CASCADE)
        async deleteById(id) {
            await db.deleteFrom("users").where("id", "=", id).execute();
        },
    };
}
