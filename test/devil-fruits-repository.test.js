import { test } from "node:test";
import assert from "node:assert/strict";
import { createDevilFruitsRepository } from "../src/repositories/devilFruits.repository.js";

const store = (fruits) => ({ read: async () => ({ DevilFruits: fruits }) });

test("JSON devil fruits repository sorts by name, fills defaults and drops scraper leftovers", async () => {
    const repo = createDevilFruitsRepository(store([
        { id: "z", Name: "Zou Zou no Mi", DebutChapter: 2, ImageFile: "Z.png", FormFiles: [{ Name: "A", File: "A.png" }], Users: [{ Name: "B", CharacterId: "b", Current: 1 }, { Name: "A", Current: false, Note: "n" }] },
        { id: "a", Name: "Aka Aka no Mi", DebutChapter: 1, Image: "u", Forms: [{ Name: "F", Image: "v" }] },
    ]));
    const all = await repo.findAll();
    assert.deepEqual(all.map((f) => f.id), ["a", "z"]);
    assert.deepEqual(all[0].Users, []);
    assert.deepEqual(all[1], {
        id: "z", Name: "Zou Zou no Mi", JapaneseName: null, EnglishName: null, Meaning: null, Type: null, SubType: null,
        DebutChapter: 2, DebutEpisode: null, FruitDebutChapter: null, Image: null, Forms: [],
        Users: [{ Name: "B", CharacterId: "b", Current: true, Note: null }, { Name: "A", CharacterId: null, Current: false, Note: "n" }],
    });
    assert.equal((await repo.findById("a")).Image, "u");
    assert.equal(await repo.findById("missing"), undefined);
});

test("JSON devil fruits repository returns an empty list without DevilFruits", async () => {
    const repo = createDevilFruitsRepository({ read: async () => ({}) });
    assert.deepEqual(await repo.findAll(), []);
});
