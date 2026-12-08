// Loads data/data.json into PostgreSQL in a single idempotent transaction (never deletes existing entities).
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "../config/env.js";
import { createDb } from "./connection.js";
import { readDocument, runMain } from "../scripts/lib/dataDocument.js";
import {
    chapterToRow,
    volumeToRow,
    arcToRow,
    characterToRow,
    fruitToRow,
    fruitUserToRow,
    organizationToRow,
    organizationMemberToRow,
} from "./rows.js";

function excludedSet(eb, sampleRow, skipColumns) {
    const update = {};
    for (const col of Object.keys(sampleRow)) {
        if (!skipColumns.includes(col)) update[col] = eb.ref(`excluded.${col}`);
    }
    return update;
}

// conflictColumn is the unique column that decides insert vs update; keepColumns are never overwritten on update
async function upsertRows(trx, table, rows, conflictColumn, keepColumns = []) {
    if (rows.length === 0) return 0;
    const skipColumns = [conflictColumn, ...keepColumns];
    await trx
        .insertInto(table)
        .values(rows)
        .onConflict((oc) => oc.column(conflictColumn).doUpdateSet((eb) => excludedSet(eb, rows[0], skipColumns)))
        .execute();
    return rows.length;
}

export async function seedDatabase(db, document) {
    const chapters = (document.Chapters ?? []).map(chapterToRow);
    const volumes = (document.Volumes ?? []).map(volumeToRow);
    const arcs = (document.Arcs ?? []).map(arcToRow);
    const characters = (document.Characters ?? []).map(characterToRow);
    const fruits = document.DevilFruits ?? [];
    const fruitRows = fruits.map(fruitToRow);
    const organizations = document.Organizations ?? [];
    const organizationRows = organizations.map(organizationToRow);

    return db.transaction().execute(async (trx) => {
        // chapter is also unique: a chapter created by POST keeps the id it already has in the database
        await upsertRows(trx, "chapters", chapters, "chapter", ["id"]);
        await upsertRows(trx, "volumes", volumes, "volume");
        await upsertRows(trx, "arcs", arcs, "id");
        await upsertRows(trx, "characters", characters, "id");
        await upsertRows(trx, "devil_fruits", fruitRows, "id");

        const existingCharacterIds = new Set(
            (await trx.selectFrom("characters").select("id").execute()).map((row) => row.id)
        );

        let userCount = 0;
        for (const fruit of fruits) {
            await trx.deleteFrom("devil_fruit_users").where("devil_fruit_id", "=", fruit.id).execute();
            const userRows = (fruit.Users ?? []).map((user, index) => {
                let characterId = user.CharacterId ?? null;
                if (characterId && !existingCharacterIds.has(characterId)) {
                    console.warn(`WARNING: character "${characterId}" for fruit "${fruit.id}" not found, storing NULL`);
                    characterId = null;
                }
                return fruitUserToRow(fruit.id, { ...user, CharacterId: characterId }, index);
            });
            if (userRows.length > 0) {
                await trx.insertInto("devil_fruit_users").values(userRows).execute();
                userCount += userRows.length;
            }
        }

        await upsertRows(trx, "organizations", organizationRows, "id");

        // Same as the fruit users: each organization replaces its members (a character that is not in the database is left out)
        let memberCount = 0;
        for (const organization of organizations) {
            await trx.deleteFrom("organization_members").where("organization_id", "=", organization.id).execute();
            const memberRows = [];
            for (const member of organization.Members ?? []) {
                if (!existingCharacterIds.has(member.CharacterId)) {
                    console.warn(`WARNING: character "${member.CharacterId}" of organization "${organization.id}" not found, skipping`);
                    continue;
                }
                memberRows.push(organizationMemberToRow(organization.id, member));
            }
            if (memberRows.length > 0) {
                await trx.insertInto("organization_members").values(memberRows).execute();
                memberCount += memberRows.length;
            }
        }

        return {
            chapters: chapters.length,
            volumes: volumes.length,
            arcs: arcs.length,
            characters: characters.length,
            devilFruits: fruitRows.length,
            devilFruitUsers: userCount,
            organizations: organizationRows.length,
            organizationMembers: memberCount,
        };
    });
}

async function main() {
    if (!config.databaseMigrationUrl) {
        throw new Error("DATABASE_MIGRATION_URL (or DATABASE_URL) is not set: configure it in .env before running db:seed");
    }
    const document = await readDocument();
    const db = createDb(config.databaseMigrationUrl);
    try {
        const counts = await seedDatabase(db, document);
        console.log("Seeded PostgreSQL:", counts);
    } finally {
        await db.destroy();
    }
}

if (path.resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
    runMain(main);
}
