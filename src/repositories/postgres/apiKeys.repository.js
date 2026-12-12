import { randomUUID } from "node:crypto";

// PostgreSQL implementation of the API keys repository. Only the HMAC of the key is stored (key_hash).
export function createApiKeysRepository(db) {
    return {
        // Creates the key unless the user already has `limit` active ones (then null, also when the user does not exist).
        // Everything runs in one transaction that locks the user's row, so two simultaneous requests cannot both pass the count.
        async createWithLimit({ userId, name, prefix, keyHash }, limit) {
            return db.transaction().execute(async (trx) => {
                const owner = await trx.selectFrom("users").select("id").where("id", "=", userId).forUpdate().executeTakeFirst();
                if (!owner) return null;

                const { count } = await trx
                    .selectFrom("api_keys")
                    .select((eb) => eb.fn.countAll().as("count"))
                    .where("user_id", "=", userId)
                    .where("revoked_at", "is", null)
                    .executeTakeFirstOrThrow();
                if (Number(count) >= limit) return null;

                const row = await trx
                    .insertInto("api_keys")
                    .values({ id: randomUUID(), user_id: userId, name, prefix, key_hash: keyHash })
                    .returning(["id", "name", "prefix", "created_at"])
                    .executeTakeFirstOrThrow();
                return { id: row.id, name: row.name, prefix: row.prefix, createdAt: row.created_at };
            });
        },

        // Active keys of the user, newest first. Never includes key_hash.
        async listActive(userId) {
            const rows = await db
                .selectFrom("api_keys")
                .select(["id", "name", "prefix", "created_at", "last_used_at"])
                .where("user_id", "=", userId)
                .where("revoked_at", "is", null)
                .orderBy("created_at", "desc")
                .limit(100)
                .execute();
            return rows.map((row) => ({ id: row.id, name: row.name, prefix: row.prefix, createdAt: row.created_at, lastUsedAt: row.last_used_at ?? null }));
        },

        // true only when the key existed, belonged to the user and was still active
        async revoke(id, userId) {
            const result = await db
                .updateTable("api_keys")
                .set({ revoked_at: new Date() })
                .where("id", "=", id)
                .where("user_id", "=", userId)
                .where("revoked_at", "is", null)
                .executeTakeFirst();
            return Number(result.numUpdatedRows) > 0;
        },

        // The owner's role comes from the join, so a role change applies to the keys at once
        async findActiveByHash(keyHash) {
            const row = await db
                .selectFrom("api_keys")
                .innerJoin("users", "users.id", "api_keys.user_id")
                .select(["api_keys.id as key_id", "api_keys.user_id as user_id", "users.role as role", "api_keys.last_used_at as last_used_at"])
                .where("api_keys.key_hash", "=", keyHash)
                .where("api_keys.revoked_at", "is", null)
                .executeTakeFirst();
            return row ? { keyId: row.key_id, userId: row.user_id, role: row.role, lastUsedAt: row.last_used_at ?? null } : undefined;
        },

        async touchLastUsed(id, date) {
            await db.updateTable("api_keys").set({ last_used_at: date }).where("id", "=", id).execute();
        },
    };
}
