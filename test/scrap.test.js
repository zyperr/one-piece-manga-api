import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "fs/promises";
import os from "os";
import path from "path";
import { fetchVolumesHtml, htmlFromApiJson, htmlFromFile } from "../src/scripts/scrap/fetchVolumesHtml.js";
import { mergeChapters } from "../src/scripts/scrap/mergeChapters.js";

const jsonResponse = (body, init = {}) =>
    new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json; charset=utf-8" }, ...init });

test("fetchVolumesHtml calls the MediaWiki API with an identifying User-Agent and returns the page HTML", async () => {
    let request;
    const fetchImpl = async (url, options) => {
        request = { url: new URL(url), options };
        return jsonResponse({ parse: { title: "x", text: "<div>hello</div>" } });
    };
    assert.equal(await fetchVolumesHtml({ fetchImpl }), "<div>hello</div>");
    assert.equal(request.url.hostname, "onepiece.fandom.com");
    assert.equal(request.url.searchParams.get("action"), "parse");
    assert.equal(request.url.searchParams.get("page"), "Chapters_and_Volumes/Volumes");
    assert.match(request.options.headers["user-agent"], /one-piece-manga-api/);
});

test("fetchVolumesHtml explains what to do when Cloudflare answers with a challenge page", async () => {
    const fetchImpl = async () => new Response("<html>Just a moment...</html>", { status: 403, headers: { "content-type": "text/html" } });
    await assert.rejects(fetchVolumesHtml({ fetchImpl }), /did not answer with JSON \(HTTP 403.*--file/s);
});

test("htmlFromApiJson reports API errors and empty answers", () => {
    assert.throws(() => htmlFromApiJson({ error: { code: "missingtitle", info: "The page you specified doesn't exist." } }), /doesn't exist/);
    assert.throws(() => htmlFromApiJson({ parse: {} }), /without the page content/);
});

test("htmlFromFile accepts the API JSON or the raw HTML", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "op-scrap-"));
    const jsonFile = path.join(dir, "api.json");
    const htmlFile = path.join(dir, "page.html");
    await writeFile(jsonFile, JSON.stringify({ parse: { text: "<p>from json</p>" } }));
    await writeFile(htmlFile, "<p>raw</p>");
    assert.equal(await htmlFromFile(jsonFile), "<p>from json</p>");
    assert.equal(await htmlFromFile(htmlFile), "<p>raw</p>");
});

test("mergeChapters keeps a chapter number only once", () => {
    const merged = mergeChapters([
        { Text: "first", Chapter: 7, Volume: 1 },
        { Text: "duplicate", Chapter: 7, Volume: 2 },
    ]);
    assert.equal(merged.length, 1);
    assert.equal(merged[0].Text, "first");
});
