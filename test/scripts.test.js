import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeChapters } from "../src/scripts/scrap/mergeChapters.js";
import { applyCovers } from "../src/scripts/migrateImagesToCloudinary.js";

test("mergeChapters keeps id, cover and summaries of stored chapters and drops invalid items", () => {
    const existing = [{ Chapter: 1, id: "keep", Cover: "c", ShortSummary: "s", CoverPageInfo: "i", coverChapter: "u" }];
    const scraped = [
        { Text: "A", Chapter: 1, Volume: 1 },
        { Text: "B", Chapter: 2, Volume: 1 },
        undefined,
        { Text: null, Chapter: null, Volume: null },
    ];
    const merged = mergeChapters(scraped, existing);
    assert.equal(merged.length, 2);
    assert.deepEqual(merged[0], { Text: "A", Chapter: 1, Volume: 1, id: "keep", Cover: "c", ShortSummary: "s", CoverPageInfo: "i", coverChapter: "u" });
    assert.ok(merged[1].id && merged[1].id !== "keep");
});

test("applyCovers rewrites the cover of every chapter of an uploaded volume", () => {
    const chapters = [
        { Chapter: 1, Volume: 1, Cover: "/static/imgs/Volume 1.png" },
        { Chapter: 2, Volume: 1, Cover: "/static/imgs/Volume 1.png" },
        { Chapter: 11, Volume: 2, Cover: "/static/imgs/Volume 2.png" },
    ];
    const updated = applyCovers(chapters, new Map([[1, "https://res.cloudinary.com/x/volume-1.png"]]));
    assert.equal(updated, 2);
    assert.equal(chapters[0].Cover, "https://res.cloudinary.com/x/volume-1.png");
    assert.equal(chapters[2].Cover, "/static/imgs/Volume 2.png");
});
