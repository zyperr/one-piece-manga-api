import { writeFile, rename } from "fs/promises";

// Writes the JSON to a temporary file and renames it, so a crash never leaves a half-written file
export async function writeJsonAtomic(file, data) {
    const tmp = `${file}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(data, null, 2), "utf-8");
    await rename(tmp, file);
}
