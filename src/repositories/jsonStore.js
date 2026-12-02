import { readFile } from "fs/promises";
import { writeJsonAtomic } from "../utils/fs.js";

// The JSON file as a tiny document store: cached reads and serialized, atomic writes.
// The entity repositories (chapters, volumes, arcs) share one store; replacing the file by a database only touches this layer.
export function createJsonStore(file) {
    let cache = null; // the whole file: { Chapters, Volumes, Arcs, ... }
    let queue = Promise.resolve(); // serializes the writes

    async function read() {
        cache ??= JSON.parse(await readFile(file, "utf-8"));
        return cache;
    }

    // `mutate(document)` runs inside the queue and returns the next document (or throws to cancel).
    // Checks and write happen together, so two concurrent requests can't clash.
    function update(mutate) {
        const run = queue.then(async () => {
            const next = await mutate(await read());
            await writeJsonAtomic(file, next);
            cache = next;
            return next;
        });
        queue = run.catch(() => {});
        return run;
    }

    return { read, update };
}
