import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile } from "fs/promises";
import os from "os";
import path from "path";
import { createApp } from "../src/app.js";
import { createJsonStore } from "../src/repositories/jsonStore.js";
import { createChaptersRepository } from "../src/repositories/chapters.repository.js";
import { createVolumesRepository } from "../src/repositories/volumes.repository.js";
import { createArcsRepository } from "../src/repositories/arcs.repository.js";

// the repositories of a data file, as src/server.js wires them
const repositories = (file) => {
    const store = createJsonStore(file);
    return { chaptersRepository: createChaptersRepository(store), volumesRepository: createVolumesRepository(store), arcsRepository: createArcsRepository(store) };
};

const API_KEY = "test-key";
const chapters = Array.from({ length: 25 }, (_, i) => ({
    id: `id-${i + 1}`,
    Text: `Chapter ${i + 1}`,
    Chapter: i + 1,
    Volume: Math.floor(i / 10) + 1,
    CoverCharacters: ["Luffy"],
    TotalPagesPerVolume: 200,
    VolumeTitle: "Title",
    Cover: `https://img.example/volume-${Math.floor(i / 10) + 1}.png`,
}));

// 12 volumes; the chapters above only belong to volumes 1-3, so volume 12 has no cover
const volumes = Array.from({ length: 12 }, (_, i) => ({
    Volume: i + 1,
    Japan: { Title: `JP ${i + 1}`, ReleaseDate: "1997-12-24", Pages: 208, Isbn: "978-4-08-872509-3" },
    US: { Title: `US ${i + 1}`, ReleaseDate: "2003-06-30", Pages: 216, Isbn: null },
    CoverCharacters: ["Luffy"],
    Chapters: [],
})).reverse(); // stored out of order on purpose: the API sorts them

// arcs of the chapters above: two closed ones and one still running (stored out of order on purpose)
const arc = (id, Arc, Saga, ChapterStart, ChapterEnd) => ({ id, Arc, Saga, ChapterStart, ChapterEnd, VolumeStart: 1, VolumeEnd: 3, EpisodeStart: 1, EpisodeEnd: 4, EpisodeNotes: null, Summary: "s", KeyPlotPoints: null });
const arcs = [arc("third", "Third Arc", "Second", 21, null), arc("first", "First Arc", "First", 1, 10), arc("second", "Second Arc", "Second", 11, 20)];

let server, base, dataFile, uploads;

const fakeImageService = {
    async uploadVolumeCover(buffer, volume) {
        uploads.push({ bytes: buffer.length, volume });
        return { url: `https://img.example/new-volume-${volume}.png` };
    },
};

function form(fields, file) {
    const body = new FormData();
    for (const [key, value] of Object.entries(fields)) {
        for (const v of [].concat(value)) body.append(key, String(v));
    }
    if (file) body.append("Cover", new Blob([file.content], { type: file.type }), file.name);
    return body;
}
const valid = (n, extra = {}) => ({ Text: "New", Chapter: n, Volume: 3, TotalPagesPerVolume: 180, VolumeTitle: "T", CoverCharacters: ["A", "B"], ...extra });
const post = (body, headers = { "x-api-key": API_KEY }) => fetch(`${base}/api/chapters`, { method: "POST", body, headers });

before(async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "op-api-"));
    dataFile = path.join(dir, "data.json");
    await writeFile(dataFile, JSON.stringify({ Chapters: chapters, Volumes: volumes, Arcs: arcs }));
    uploads = [];
    const app = createApp({
        ...repositories(dataFile),
        imageService: fakeImageService,
        apiKey: API_KEY,
        uploadMaxBytes: 1024,
    });
    await new Promise((resolve) => { server = app.listen(0, resolve); });
    base = `http://localhost:${server.address().port}`;
});
after(() => server.close());

test("GET /api/chapters paginates (default 10 per page)", async () => {
    const res = await fetch(`${base}/api/chapters`);
    const json = await res.json();
    assert.equal(res.status, 200);
    assert.equal(json.chapters.length, 10);
    assert.equal(json.totalItems, 25);
    assert.equal(json.pages, 3);
    assert.equal(json.currentPage, 1);
});

test("GET /api/chapters last page is partial, page beyond is 404", async () => {
    const last = await (await fetch(`${base}/api/chapters?page=3`)).json();
    assert.equal(last.chapters.length, 5);
    assert.equal(last.dataPerPage, 5);
    assert.equal((await fetch(`${base}/api/chapters?page=4`)).status, 404);
});

test("GET /api/chapters rejects invalid query params with 400", async () => {
    for (const q of ["page=0", "page=abc", "perPage=11", "volume=abc"]) {
        assert.equal((await fetch(`${base}/api/chapters?${q}`)).status, 400, q);
    }
});

test("GET /api/chapters?volume filters by volume number", async () => {
    const json = await (await fetch(`${base}/api/chapters?volume=Volume_2`)).json();
    assert.equal(json.chapters.length, 10);
    assert.ok(json.chapters.every((c) => c.Volume === 2));
    assert.equal((await fetch(`${base}/api/chapters?volume=Volume_99`)).status, 404);
});

test("GET /api/chapters/:id", async () => {
    const ok = await fetch(`${base}/api/chapters/id-5`);
    assert.equal(ok.status, 200);
    assert.equal((await ok.json()).Chapter, 5);
    assert.equal((await fetch(`${base}/api/chapters/nope`)).status, 404);
});

test("unknown route is a JSON 404", async () => {
    const res = await fetch(`${base}/nope`);
    assert.equal(res.status, 404);
    assert.deepEqual(await res.json(), { error: "Route not found" });
});

test("POST without or with a wrong API key is 401 and never reaches the uploader", async () => {
    const file = { content: "x".repeat(10), type: "image/png", name: "a.png" };
    assert.equal((await post(form(valid(100), file), {})).status, 401);
    assert.equal((await post(form(valid(100), file), { "x-api-key": "wrong" })).status, 401);
    assert.equal(uploads.length, 0);
    assert.equal((await fetch(`${base}/api/chapters/id-1`)).status, 200); // data untouched
});

test("POST with API key and cover creates the chapter (201) with the Cloudinary URL", async () => {
    const res = await post(form(valid(101), { content: "x".repeat(10), type: "image/png", name: "any-name.png" }));
    const json = await res.json();
    assert.equal(res.status, 201);
    assert.equal(json.Chapter, 101);
    assert.equal(json.Volume, 3);
    assert.deepEqual(json.CoverCharacters, ["A", "B"]);
    assert.equal(json.Cover, "https://img.example/new-volume-3.png");
    assert.ok(json.id);
    assert.equal(uploads.at(-1).volume, 3);
    const stored = JSON.parse(await readFile(dataFile, "utf-8")).Chapters;
    assert.ok(stored.some((c) => c.Chapter === 101));
});

test("POST without cover reuses the cover of the volume", async () => {
    const res = await post(form(valid(102, { Volume: 1 })));
    assert.equal(res.status, 201);
    assert.equal((await res.json()).Cover, "https://img.example/volume-1.png");
});

test("POST ignores unknown fields such as id", async () => {
    const res = await post(form(valid(103, { id: "hacked", admin: "true" })));
    const json = await res.json();
    assert.equal(res.status, 201);
    assert.notEqual(json.id, "hacked");
    assert.equal(json.admin, undefined);
});

test("POST with invalid data is 400 with details", async () => {
    const res = await post(form({ Text: "x", Chapter: "abc", Volume: 1 }));
    const json = await res.json();
    assert.equal(res.status, 400);
    assert.ok(Array.isArray(json.errors) && json.errors.length > 0);
});

test("POST duplicated chapter number is 409", async () => {
    assert.equal((await post(form(valid(1)))).status, 409);
});

test("POST with a non-image file is 400 and a too big image is 413", async () => {
    assert.equal((await post(form(valid(110), { content: "hello", type: "text/plain", name: "a.txt" }))).status, 400);
    assert.equal((await post(form(valid(111), { content: "x".repeat(5000), type: "image/png", name: "a.png" }))).status, 413);
});

test("concurrent POSTs of the same chapter: exactly one wins, file stays valid", async () => {
    const results = await Promise.all([1, 2, 3, 4, 5].map(() => post(form(valid(200)))));
    const statuses = results.map((r) => r.status).sort();
    assert.deepEqual(statuses, [201, 409, 409, 409, 409]);
    const stored = JSON.parse(await readFile(dataFile, "utf-8")).Chapters;
    assert.equal(stored.filter((c) => c.Chapter === 200).length, 1);
});

test("malformed JSON body is 400", async () => {
    const res = await fetch(`${base}/api/chapters`, { method: "POST", headers: { "x-api-key": API_KEY, "content-type": "application/json" }, body: "{bad" });
    assert.equal(res.status, 400);
});

test("API key not configured: write endpoints are closed (503)", async () => {
    const app = createApp({ ...repositories(dataFile), imageService: fakeImageService, apiKey: "" });
    const s = await new Promise((resolve) => { const srv = app.listen(0, () => resolve(srv)); });
    const res = await fetch(`http://localhost:${s.address().port}/api/chapters`, { method: "POST", body: form(valid(300)), headers: { "x-api-key": "anything" } });
    s.close();
    assert.equal(res.status, 503);
});

test("GET /api/volumes lists volumes sorted, with the cover of their chapters", async () => {
    const res = await fetch(`${base}/api/volumes`);
    const json = await res.json();
    assert.equal(res.status, 200);
    assert.equal(json.volumes.length, 10);
    assert.deepEqual(json.volumes.map((v) => v.Volume), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    assert.equal(json.totalItems, 12);
    assert.equal(json.pages, 2);
    assert.equal(json.volumes[0].Cover, "https://img.example/volume-1.png");
    assert.equal(json.volumes[0].Japan.Title, "JP 1");
    assert.equal(json.volumes[3].Cover, null); // no chapter of volume 4 in the fixture
});

test("GET /api/volumes paginates and validates", async () => {
    const page2 = await (await fetch(`${base}/api/volumes?page=2`)).json();
    assert.deepEqual(page2.volumes.map((v) => v.Volume), [11, 12]);
    assert.equal(page2.dataPerPage, 2);
    assert.equal((await fetch(`${base}/api/volumes?page=3`)).status, 404);
    assert.equal((await fetch(`${base}/api/volumes?perPage=11`)).status, 400);
});

test("GET /api/volumes/:number", async () => {
    const ok = await fetch(`${base}/api/volumes/2`);
    const json = await ok.json();
    assert.equal(ok.status, 200);
    assert.equal(json.Volume, 2);
    assert.equal(json.US.Title, "US 2");
    assert.equal(json.Cover, "https://img.example/volume-2.png");
    assert.equal((await fetch(`${base}/api/volumes/999`)).status, 404);
    for (const bad of ["abc", "0", "-1", "1.5"]) {
        assert.equal((await fetch(`${base}/api/volumes/${bad}`)).status, 400, bad);
    }
});

test("GET /api/arcs lists the arcs in story order and marks the one that is running", async () => {
    const json = await (await fetch(`${base}/api/arcs`)).json();
    assert.deepEqual(json.arcs.map((a) => a.id), ["first", "second", "third"]);
    assert.deepEqual(json.arcs.map((a) => a.Ongoing), [false, false, true]);
    assert.equal(json.arcs[2].ChapterEnd, null);
    assert.equal(json.totalItems, 3);
});

test("GET /api/arcs?saga= filters (any case) and 404s when nothing matches", async () => {
    const json = await (await fetch(`${base}/api/arcs?saga=second`)).json();
    assert.deepEqual(json.arcs.map((a) => a.id), ["second", "third"]);
    assert.equal((await fetch(`${base}/api/arcs?saga=Nope`)).status, 404);
});

test("GET /api/arcs/:id returns the arc; unknown ids are 404 and malformed ids are 400", async () => {
    const res = await fetch(`${base}/api/arcs/second`);
    assert.equal(res.status, 200);
    assert.equal((await res.json()).Arc, "Second Arc");
    assert.equal((await fetch(`${base}/api/arcs/missing`)).status, 404);
    assert.equal((await fetch(`${base}/api/arcs/Not_An_Id`)).status, 400);
});

test("GET /api/arcs/:id/chapters and /api/chapters?arc= list the chapters of the arc", async () => {
    const byPath = await (await fetch(`${base}/api/arcs/second/chapters`)).json();
    assert.equal(byPath.totalItems, 10);
    assert.deepEqual(byPath.chapters.map((c) => c.Chapter), [11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);

    const byQuery = await (await fetch(`${base}/api/chapters?arc=second`)).json();
    assert.deepEqual(byQuery.chapters.map((c) => c.Chapter), byPath.chapters.map((c) => c.Chapter));

    const running = await (await fetch(`${base}/api/arcs/third/chapters?perPage=10`)).json();
    // no upper limit: it starts at 21 and also takes the chapters that other tests added later
    assert.deepEqual(running.chapters.slice(0, 5).map((c) => c.Chapter), [21, 22, 23, 24, 25]);
    assert.ok(running.totalItems >= 5);
    assert.equal((await fetch(`${base}/api/arcs/third/chapters?page=2&perPage=3`)).status, 200);
    assert.equal((await fetch(`${base}/api/arcs/missing/chapters`)).status, 404);
});

test("chapters come with their arc and saga, and volume and arc filters are exclusive", async () => {
    const json = await (await fetch(`${base}/api/chapters?page=2`)).json();
    const chapter = json.chapters.find((c) => c.Chapter === 11);
    assert.equal(chapter.Arc, "Second Arc");
    assert.equal(chapter.ArcId, "second");
    assert.equal(chapter.Saga, "Second");

    const res = await fetch(`${base}/api/chapters?volume=Volume_1&arc=first`);
    assert.equal(res.status, 400);
    assert.match((await res.json()).error, /either volume or arc/);
});

test("without arcs in the file the endpoints answer 404 and chapters have no arc", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "op-noarcs-"));
    const file = path.join(dir, "data.json");
    await writeFile(file, JSON.stringify({ Chapters: chapters }));
    const app = createApp({ ...repositories(file), imageService: fakeImageService, apiKey: API_KEY });
    const s = await new Promise((resolve) => { const srv = app.listen(0, () => resolve(srv)); });
    const url = `http://localhost:${s.address().port}`;
    const arcsRes = await fetch(`${url}/api/arcs`);
    const chapter = (await (await fetch(`${url}/api/chapters`)).json()).chapters[0];
    s.close();
    assert.equal(arcsRes.status, 404);
    assert.equal(chapter.Arc, undefined);
});
