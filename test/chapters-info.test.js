import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchChapterHtml } from "../src/scripts/scrap/fetchChapterHtml.js";
import { parseChapterArgs, chaptersToFetch, applyChapterInfo } from "../src/scripts/scrap/chapterInfo.js";

const jsonResponse = (body) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json; charset=utf-8" } });

test("fetchChapterHtml asks the MediaWiki API for the page of the chapter", async () => {
    let request;
    const fetchImpl = async (url, options) => {
        request = { url: new URL(url), options };
        return jsonResponse({ parse: { title: "Chapter 1111", text: "<p>hello</p>" } });
    };
    assert.equal(await fetchChapterHtml(1111, { fetchImpl }), "<p>hello</p>");
    assert.equal(request.url.searchParams.get("action"), "parse");
    assert.equal(request.url.searchParams.get("page"), "Chapter_1111");
    assert.match(request.options.headers["user-agent"], /one-piece-manga-api/);
});

test("fetchChapterHtml fails clearly on a challenge page or a missing chapter", async () => {
    const blocked = async () => new Response("<html>Just a moment...</html>", { status: 403, headers: { "content-type": "text/html" } });
    await assert.rejects(fetchChapterHtml(5, { fetchImpl: blocked }), /chapter 5 \(HTTP 403/);
    const missing = async () => jsonResponse({ error: { code: "missingtitle", info: "The page you specified doesn't exist." } });
    await assert.rejects(fetchChapterHtml(99999, { fetchImpl: missing }), /doesn't exist/);
});

test("parseChapterArgs", () => {
    assert.deepEqual(parseChapterArgs([]), { dryRun: false, all: false, from: undefined, to: undefined });
    assert.deepEqual(parseChapterArgs(["--from", "1111", "--to", "1190", "--dry-run"]), { dryRun: true, all: false, from: 1111, to: 1190 });
    assert.deepEqual(parseChapterArgs(["--all", "--from", "x"]), { dryRun: false, all: true, from: undefined, to: undefined });
});

const chapters = [
    { Chapter: 3, ShortSummary: "s3" },
    { Chapter: 1111 },
    { Chapter: 1110, ShortSummary: "s" },
    { Chapter: 1112, ShortSummary: "" },
];

test("chaptersToFetch: by default only chapters without summary, sorted", () => {
    assert.deepEqual(chaptersToFetch(chapters), [1111, 1112]);
});

test("chaptersToFetch: --all and ranges", () => {
    assert.deepEqual(chaptersToFetch(chapters, { all: true }), [3, 1110, 1111, 1112]);
    assert.deepEqual(chaptersToFetch(chapters, { from: 1110, to: 1111 }), [1110, 1111]);
    assert.deepEqual(chaptersToFetch(chapters, { from: 1111 }), [1111, 1112]);
});

test("applyChapterInfo copies the fields, never erases with null and counts the chapters that changed", () => {
    const stored = [
        { Chapter: 1, ShortSummary: "old", CoverPageInfo: "keep" },
        { Chapter: 2 },
        { Chapter: 3, ShortSummary: "same" },
        { Chapter: 4 },
    ];
    const info = new Map([
        [1, { ShortSummary: "new", CoverPageInfo: null, coverChapter: "https://img/1" }],
        [2, { ShortSummary: "s2", CoverPageInfo: "c2", coverChapter: null }],
        [3, { ShortSummary: "same", CoverPageInfo: null, coverChapter: null }],
    ]);
    assert.equal(applyChapterInfo(stored, info), 2);
    assert.deepEqual(stored[0], { Chapter: 1, ShortSummary: "new", CoverPageInfo: "keep", coverChapter: "https://img/1" });
    assert.deepEqual(stored[1], { Chapter: 2, ShortSummary: "s2", CoverPageInfo: "c2" });
    assert.deepEqual(stored[3], { Chapter: 4 });
});
