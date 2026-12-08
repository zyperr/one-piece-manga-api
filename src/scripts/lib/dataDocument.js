import { readFile } from "fs/promises";
import { config } from "../../config/env.js";
import { writeJsonAtomic } from "../../utils/fs.js";

// Shared by the scripts that update data/data.json

// The whole file. With `fallback`, a missing or broken file gives that value instead of an error.
export async function readDocument({ fallback } = {}) {
    try {
        return JSON.parse(await readFile(config.dataFile, "utf-8"));
    } catch (err) {
        if (fallback === undefined) throw err;
        console.log("No previous data file, creating a new one");
        return fallback;
    }
}

export const writeDocument = (document) => writeJsonAtomic(config.dataFile, document);

// Never overwrite the stored data with an empty result (page changed, blocked...)
export function assertNotEmpty(items, what) {
    if (items.length > 0) return;
    throw new Error(`The scrape returned 0 ${what}: data/data.json was left untouched`);
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Some errors have no message (e.g. pg's AggregateError when nothing listens on the port): fall back to codes and inner errors
export function describeError(err) {
    if (err?.message) return err.message;
    const inner = (err?.errors ?? []).map((e) => e?.code || e?.message).filter(Boolean);
    return [err?.code, ...inner].filter(Boolean).join(", ") || String(err);
}

// Entry point of a script: prints the error and sets the exit code instead of crashing with a stack trace
export function runMain(main) {
    main().catch((err) => {
        console.error("Error happened:", describeError(err));
        process.exitCode = 1;
    });
}
