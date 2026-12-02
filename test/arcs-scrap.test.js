import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRange, parseEpisodes, arcSlug, normalizeArcs, findChapterGaps } from "../src/scripts/scrap/normalizeArcs.js";
import { fetchArcsHtml } from "../src/scripts/scrap/fetchArcsHtml.js";

// strings as the wiki writes them (read with extractArcs.js)
const raw = (extra) => ({
    saga: "East Blue Saga", anchor: "Orange_Town_Arc", name: "Orange Town Arc", summary: "Luffy and Zoro arrive.",
    chapters: "Chapters: 14 (8-21)", episodes: "Episodes: 5 (4-8)", volumes: "Volumes: 3 (1-3)", keyPlotPoints: "Nami is introduced", ...extra,
});

test("parseRange: ranges, single values and arcs that are still running", () => {
    assert.deepEqual(parseRange("Chapters: 14 (8-21)"), { start: 8, end: 21 });
    assert.deepEqual(parseRange("Volume: 1 (1)"), { start: 1, end: 1 });
    assert.deepEqual(parseRange("Chapters: 76 (1126-)"), { start: 1126, end: null });
    assert.equal(parseRange("Chapters: none"), null);
    assert.equal(parseRange(null), null);
});

test("parseEpisodes: broken ranges and notes", () => {
    assert.deepEqual(parseEpisodes("Episodes: 5 (4-8)"), { start: 4, end: 8, notes: null });
    assert.deepEqual(parseEpisodes("Episodes: 7 (45, 48-53); Episodes 50 and 51 are fillers."), { start: 45, end: 53, notes: "Episodes 50 and 51 are fillers." });
    assert.deepEqual(parseEpisodes("Episodes: 46 (264-290, 293-302 and 304-312); Episodes 279-283 are recaps."), { start: 264, end: 312, notes: "Episodes 279-283 are recaps." });
    assert.deepEqual(parseEpisodes("Episodes: 2 (62-63). The ending of the anime-only Warship Island Arc in Episode 61 partially adapts Chapter 101."),
        { start: 62, end: 63, notes: "The ending of the anime-only Warship Island Arc in Episode 61 partially adapts Chapter 101." });
    assert.deepEqual(parseEpisodes("Episodes: 25 (1156-)"), { start: 1156, end: null, notes: null });
    assert.deepEqual(parseEpisodes(null), { start: null, end: null, notes: null });
});

test("arcSlug builds a stable id from the wiki anchor", () => {
    assert.equal(arcSlug("Romance_Dawn_Arc"), "romance-dawn");
    assert.equal(arcSlug("Post-Enies_Lobby_Arc"), "post-enies-lobby");
    assert.equal(arcSlug("Fish-Man_Island_Arc"), "fish-man-island");
    assert.equal(arcSlug("Wano Country Arc"), "wano-country");
});

test("normalizeArcs builds the stored arc and drops the saga suffix", () => {
    const { arcs, skipped } = normalizeArcs([raw()]);
    assert.deepEqual(skipped, []);
    assert.deepEqual(arcs[0], {
        id: "orange-town", Arc: "Orange Town Arc", Saga: "East Blue",
        ChapterStart: 8, ChapterEnd: 21, VolumeStart: 1, VolumeEnd: 3,
        EpisodeStart: 4, EpisodeEnd: 8, EpisodeNotes: null,
        Summary: "Luffy and Zoro arrive.", KeyPlotPoints: "Nami is introduced",
    });
});

test("normalizeArcs sorts by chapter, skips entries without chapters and rejects repeated ids", () => {
    const later = raw({ anchor: "Syrup_Village_Arc", name: "Syrup Village Arc", chapters: "Chapters: 20 (22-41)" });
    const special = raw({ anchor: "Recaps", name: "Recaps", chapters: null });
    const { arcs, skipped } = normalizeArcs([later, raw(), special]);
    assert.deepEqual(arcs.map((a) => a.id), ["orange-town", "syrup-village"]);
    assert.deepEqual(skipped, ["Recaps"]);
    assert.throws(() => normalizeArcs([raw(), raw()]), /same id: orange-town/);
});

test("normalizeArcs keeps the arc that is still running open", () => {
    const { arcs } = normalizeArcs([raw({ anchor: "Elbaph_Arc", name: "Elbaph Arc", chapters: "Chapters: 76 (1126-)", episodes: "Episodes: 25 (1156-)", volumes: "Volumes: 6 (111-)" })]);
    assert.equal(arcs[0].ChapterEnd, null);
    assert.equal(arcs[0].EpisodeEnd, null);
    assert.equal(arcs[0].VolumeStart, 111);
    assert.equal(arcs[0].VolumeEnd, null);
});

test("findChapterGaps reports holes and overlaps, and is empty when arcs fit", () => {
    const arc = (Arc, ChapterStart, ChapterEnd) => ({ Arc, ChapterStart, ChapterEnd });
    assert.deepEqual(findChapterGaps([arc("A", 1, 7), arc("B", 8, 21), arc("C", 22, null)]), []);
    assert.equal(findChapterGaps([arc("A", 1, 7), arc("B", 9, 21)]).length, 1);
    assert.equal(findChapterGaps([arc("A", 1, 10), arc("B", 8, 21)]).length, 1);
    assert.equal(findChapterGaps([arc("A", 1, null), arc("B", 8, 21)]).length, 1);
});

test("fetchArcsHtml asks the API for the Story_Arcs page", async () => {
    let url;
    const fetchImpl = async (u) => {
        url = new URL(u);
        return new Response(JSON.stringify({ parse: { text: "<h3>x</h3>" } }), { status: 200, headers: { "content-type": "application/json" } });
    };
    assert.equal(await fetchArcsHtml({ fetchImpl }), "<h3>x</h3>");
    assert.equal(url.searchParams.get("page"), "Story_Arcs");
});
