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

        // Makes the roles match ADMIN_GITHUB_IDS: admin for the ids in the list, user for everybody else.
        // Only the rows that change are touched. Returns how many changed.
        async syncRoles(adminGithubIds) {
            return db.transaction().execute(async (trx) => {
                let changed = 0;
                if (adminGithubIds.length > 0) {
                    const promoted = await trx.updateTable("users").set({ role: "admin" }).where("github_id", "in", adminGithubIds).where("role", "<>", "admin").executeTakeFirst();
                    changed += Number(promoted.numUpdatedRows);
                }
                let demote = trx.updateTable("users").set({ role: "user" }).where("role", "<>", "user");
                if (adminGithubIds.length > 0) demote = demote.where("github_id", "not in", adminGithubIds);
                changed += Number((await demote.executeTakeFirst()).numUpdatedRows);
                return changed;
            });
        },

        // The sessions of the user go with it (ON DELETE CASCADE)
        async deleteById(id) {
            await db.deleteFrom("users").where("id", "=", id).execute();
        },
    };
}
