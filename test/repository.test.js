import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile } from "fs/promises";
import os from "os";
import path from "path";
import { createJsonStore } from "../src/repositories/jsonStore.js";
import { createChaptersRepository } from "../src/repositories/chapters.repository.js";

test("creating a chapter keeps the other keys of data.json (Volumes)", async () => {
    const file = path.join(await mkdtemp(path.join(os.tmpdir(), "op-repo-")), "data.json");
    const volumes = [{ Volume: 1, Chapters: [1] }];
    await writeFile(file, JSON.stringify({ Chapters: [{ id: "a", Chapter: 1, Volume: 1 }], Volumes: volumes }));

    const repository = createChaptersRepository(createJsonStore(file));
    await repository.create({ id: "b", Chapter: 2, Volume: 1 });

    const stored = JSON.parse(await readFile(file, "utf-8"));
    assert.equal(stored.Chapters.length, 2);
    assert.deepEqual(stored.Volumes, volumes);
});
