// Applies pending PostgreSQL migrations (or reverts the last one with --down).
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FileMigrationProvider, Migrator } from "kysely/migration";
import { config } from "../config/env.js";
import { createDb } from "./connection.js";
import { runMain } from "../scripts/lib/dataDocument.js";

const migrationsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "migrations");

export function createMigrator(db) {
    return new Migrator({
        db,
        provider: new FileMigrationProvider({ fs, path, migrationFolder: migrationsDir }),
    });
}

export async function runMigrations(db, { down = false } = {}) {
    const migrator = createMigrator(db);
    const { error, results } = down ? await migrator.migrateDown() : await migrator.migrateToLatest();

    for (const item of results ?? []) {
        console.log(`${item.status}: ${item.migrationName} (${item.direction})`);
    }
    if (error) throw error;
    if (!results || results.length === 0) console.log("No migrations to apply");
}

async function main() {
    if (!config.databaseMigrationUrl) {
        throw new Error("DATABASE_MIGRATION_URL (or DATABASE_URL) is not set: configure it in .env before running db:migrate");
    }
    const db = createDb(config.databaseMigrationUrl);
    try {
        await runMigrations(db, { down: process.argv.includes("--down") });
    } finally {
        await db.destroy();
    }
}

if (path.resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
    runMain(main);
}
