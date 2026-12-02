import { test } from "node:test";
import assert from "node:assert/strict";
import { volumesWithoutCloudCover, fetchCoverInfo, parseCoverArgs } from "../src/scripts/wikiCovers.js";

test("volumesWithoutCloudCover lists the volumes that have a chapter without a Cloudinary url, sorted", () => {
    const document = {
        Chapters: [
            { Chapter: 1, Volume: 1, Cover: "https://res.cloudinary.com/x/volume-1.png" },
            { Chapter: 2, Volume: 1, Cover: "https://res.cloudinary.com/x/volume-1.png" },
            { Chapter: 3, Volume: 30, Cover: "/static/imgs/Volume 30.png" },
            { Chapter: 4, Volume: 19 },
            { Chapter: 5, Volume: 19 },
            { Chapter: 6, Volume: 2, Cover: "https://res.cloudinary.com/x/volume-2.png" },
            { Chapter: 7, Volume: 2 }, // one chapter of the volume still lacks it
        ],
    };
    assert.deepEqual(volumesWithoutCloudCover(document), [2, 19, 30]);
});

// shape of the real answer of the wiki API (formatversion=2)
const page = (volume, extension, found) => found
    ? { title: `File:Volume ${volume}.${extension}`, imageinfo: [{ url: `https://static.wikia.nocookie.net/onepiece/images/a/a1/Volume_${volume}.${extension}/revision/latest?cb=1`, size: 2375300, width: 760, height: 1200, mime: `image/${extension}` }] }
    : { title: `File:Volume ${volume}.${extension}`, missing: true, known: false };
const jsonResponse = (body) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json; charset=utf-8" } });

test("fetchCoverInfo asks for PNG first and falls back to JPG for the volumes it did not find", async () => {
    const requested = [];
    const fetchImpl = async (url, options) => {
        const titles = new URL(url).searchParams.get("titles").split("|");
        requested.push({ titles, userAgent: options.headers["user-agent"] });
        return jsonResponse({ query: { pages: titles.map((title) => {
            const [, volume, extension] = title.match(/^File:Volume (\d+)\.(\w+)$/);
            const exists = (volume === "19" && extension === "png") || (volume === "44" && extension === "jpg");
            return page(volume, extension, exists);
        }) } });
    };
    const found = await fetchCoverInfo([19, 44, 120], { fetchImpl });

    assert.deepEqual([...found.keys()].sort((a, b) => a - b), [19, 44]);
    assert.equal(found.get(19).width, 760);
    assert.match(found.get(44).url, /Volume_44\.jpg/);
    assert.deepEqual(requested.map((r) => r.titles), [
        ["File:Volume 19.png", "File:Volume 44.png", "File:Volume 120.png"],
        ["File:Volume 44.jpg", "File:Volume 120.jpg"],
    ]);
    assert.match(requested[0].userAgent, /one-piece-manga-api/);
});

test("fetchCoverInfo splits the titles in groups of 50 (MediaWiki limit)", async () => {
    const sizes = [];
    const fetchImpl = async (url) => {
        sizes.push(new URL(url).searchParams.get("titles").split("|").length);
        return jsonResponse({ query: { pages: [] } });
    };
    await fetchCoverInfo(Array.from({ length: 120 }, (_, i) => i + 1), { fetchImpl });
    assert.deepEqual(sizes.slice(0, 3), [50, 50, 20]);
});

test("fetchCoverInfo fails clearly when the API does not answer with JSON", async () => {
    const fetchImpl = async () => new Response("<html>Just a moment...</html>", { status: 403, headers: { "content-type": "text/html" } });
    await assert.rejects(fetchCoverInfo([19], { fetchImpl }), /did not answer with JSON \(HTTP 403/);
});

test("parseCoverArgs reads --dry-run, --replace and --volumes", () => {
    assert.deepEqual(parseCoverArgs([]), { dryRun: false, replace: false, all: false, volumes: undefined });
    assert.deepEqual(parseCoverArgs(["--dry-run", "--volumes", "19,44,x"]), { dryRun: true, replace: false, all: false, volumes: [19, 44] });
    assert.deepEqual(parseCoverArgs(["--volumes", "110", "--replace"]), { dryRun: false, replace: true, all: false, volumes: [110] });
    assert.deepEqual(parseCoverArgs(["--all", "--replace", "--dry-run"]), { dryRun: true, replace: true, all: true, volumes: undefined });
});
