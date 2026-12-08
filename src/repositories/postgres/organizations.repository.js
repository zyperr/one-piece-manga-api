import { rowToOrganization } from "../../db/rows.js";

// PostgreSQL implementation of the organizations repository (member counts come from organization_members).
export function createOrganizationsRepository(db) {
    const withCounts = (row, counts) => ({
        ...rowToOrganization(row),
        MemberCount: Number(counts?.member_count ?? 0),
        CurrentMemberCount: Number(counts?.current_member_count ?? 0),
    });

    const countsQuery = () =>
        db
            .selectFrom("organization_members")
            .select((eb) => [
                "organization_id",
                eb.fn.countAll().as("member_count"),
                eb.fn.countAll().filterWhere("is_current", "=", true).as("current_member_count"),
            ])
            .groupBy("organization_id");

    return {
        async findAll() {
            const [rows, countRows] = await Promise.all([
                db.selectFrom("organizations").selectAll().execute(),
                countsQuery().execute(),
            ]);
            const counts = new Map(countRows.map((row) => [row.organization_id, row]));
            return rows
                .map((row) => withCounts(row, counts.get(row.id)))
                .sort((a, b) => a.Name.localeCompare(b.Name));
        },

        async findById(id) {
            const row = await db.selectFrom("organizations").selectAll().where("id", "=", id).executeTakeFirst();
            if (!row) return undefined;
            const counts = await countsQuery().where("organization_id", "=", id).executeTakeFirst();
            return withCounts(row, counts);
        },
    };
}
