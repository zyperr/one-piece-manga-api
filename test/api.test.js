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
import { createCharactersRepository } from "../src/repositories/characters.repository.js";
import { createDevilFruitsRepository } from "../src/repositories/devilFruits.repository.js";
import { createOrganizationsRepository } from "../src/repositories/organizations.repository.js";
import { buildAuthConfig } from "../src/config/env.js";
import { createMemoryAuthRepositories, createTestApiKey } from "./helpers/memoryAuthRepositories.js";
import { HIGH_LIMITS } from "./helpers/rateLimits.js";

// the repositories of a data file, as src/server.js wires them
const repositories = (file) => {
    const store = createJsonStore(file);
    return {
        chaptersRepository: createChaptersRepository(store),
        volumesRepository: createVolumesRepository(store),
        arcsRepository: createArcsRepository(store),
        charactersRepository: createCharactersRepository(store),
        devilFruitsRepository: createDevilFruitsRepository(store),
        organizationsRepository: createOrganizationsRepository(store),
    };
};

// API keys of the tests live in the in-memory repositories (fake pepper: nothing real)
const PEPPER = "test-pepper-for-the-api-tests-0123456789";
const authConfig = buildAuthConfig({ API_KEY_PEPPER: PEPPER });
const memoryAuth = createMemoryAuthRepositories();
let ADMIN_KEY, USER_KEY;
const keyDeps = { authConfig, apiKeysRepository: memoryAuth.apiKeysRepository };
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

const char = (id, Name, extra = {}) => ({
    id,
    Name,
    JapaneseName: null,
    RomanizedName: null,
    Epithet: null,
    Alias: [],
    Bounty: 100000000,
    BountyAtLeast: false,
    BountyStars: null,
    Status: "Alive",
    Age: 20,
    Birthday: null,
    HeightCm: 175,
    Origin: "East Blue",
    Affiliations: ["Straw Hat Pirates"],
    Occupations: ["Pirate"],
    DevilFruits: [],
    DebutChapter: 1,
    DebutEpisode: 1,
    ...extra,
});
const characters = [
    char("roronoa-zoro", "Roronoa Zoro", { Epithet: "Pirate Hunter", Bounty: 1111000000, DebutChapter: 3 }),
    char("monkey-d-luffy", "Monkey D. Luffy", {
        Epithet: "Straw Hat Luffy",
        Alias: ["Lucy", "Luffy-tarou"],
        Bounty: 3000000000,
        DevilFruits: [{ Name: "Gomu Gomu no Mi", EnglishName: "Gum-Gum Fruit", Meaning: "Rubber", Type: "Paramecia" }],
        Affiliations: ["Straw Hat Pirates", "Four Emperors"],
        DebutChapter: 1,
    }),
    char("silvers-rayleigh", "Silvers Rayleigh", {
        Epithet: "Dark King",
        Bounty: null,
        Affiliations: ["Roger Pirates"],
        DebutChapter: 19,
    }),
    char("portgas-d-ace", "Portgas D. Ace", {
        Epithet: "Fire Fist Ace",
        Bounty: 550000000,
        Status: "Deceased",
        DevilFruits: [{ Name: "Mera Mera no Mi", EnglishName: "Flame-Flame Fruit", Meaning: "Flame", Type: "Logia" }],
        Affiliations: ["Whitebeard Pirates", "Spade Pirates"],
        DebutChapter: 15,
    }),
    char("buggy", "Buggy", { Epithet: "Star Clown", Bounty: 3189000000, DevilFruits: [{ Name: "Bara Bara no Mi", EnglishName: null, Meaning: null, Type: "Paramecia" }], Affiliations: ["Cross Guild", "Four Emperors"], DebutChapter: 9 }),
    char("nami", "Nami", { Epithet: "Cat Burglar", Bounty: 366000000, DebutChapter: 8 }),
    char("usopp", "Usopp", { Epithet: "God Usopp", Alias: ["Sogeking"], Bounty: 500000000, DebutChapter: 23 }),
    char("sanji", "Sanji", { Epithet: "Black Leg", Alias: ["Mr. Prince"], Bounty: 1032000000, DebutChapter: 12 }),
    char("arlong", "Arlong", { Bounty: 20000000, Affiliations: ["Arlong Pirates"], DebutChapter: 22 }),
    char("crocodile", "Crocodile", { Alias: ["Mr. 0"], Bounty: 1965000000, DevilFruits: [{ Name: "Suna Suna no Mi", EnglishName: null, Meaning: null, Type: "Logia" }], Affiliations: ["Cross Guild", "Baroque Works (former)"], DebutChapter: 24 }),
    char("jinbe", "Jinbe", { Epithet: "Knight of the Sea", Bounty: 1100000000, Affiliations: ["Straw Hat Pirates", "Sun Pirates (former)"], DebutChapter: 25 }),
    char("sabo", "Sabo", { Bounty: 602000000, DebutChapter: 14, Affiliations: ["Revolutionary Army"] }),
    char("alvida", "Alvida", { Bounty: 5000000, DevilFruits: [{ Name: "Sube Sube no Mi", EnglishName: null, Meaning: null, Type: "Paramecia" }], Affiliations: ["Alvida Pirates", "Cross Guild"], DebutChapter: 2 }),
];
const devilFruits = [
    { id: "gomu-gomu-no-mi", Name: "Gomu Gomu no Mi", JapaneseName: null, EnglishName: "Gum-Gum Fruit", Meaning: "Rubber", Type: "Zoan", SubType: "Mythical", DebutChapter: 1, DebutEpisode: 4, FruitDebutChapter: 1, Image: "https://res.cloudinary.com/demo/image/upload/v1/devil-fruits/gomu-gomu-no-mi.png", Forms: [{ Name: "Gear Fifth", Image: "https://res.cloudinary.com/demo/image/upload/v1/devil-fruits/gomu-gomu-no-mi-gear-fifth.png" }, { Name: "No Image Form", Image: null }], Users: [{ Name: "Monkey D. Luffy", CharacterId: "monkey-d-luffy", Current: true, Note: null }] },
    { id: "mera-mera-no-mi", Name: "Mera Mera no Mi", JapaneseName: null, EnglishName: "Flame-Flame Fruit", Meaning: "Sound of fire burning", Type: "Logia", SubType: null, DebutChapter: 158, DebutEpisode: 94, FruitDebutChapter: 700, Users: [{ Name: "Sabo", CharacterId: "sabo", Current: true, Note: null }, { Name: "Portgas D. Ace", CharacterId: "portgas-d-ace", Current: false, Note: null }] },
    { id: "bara-bara-no-mi", Name: "Bara Bara no Mi", JapaneseName: null, EnglishName: null, Meaning: null, Type: "Paramecia", SubType: null, DebutChapter: 9, DebutEpisode: 5, FruitDebutChapter: null, Users: [{ Name: "Buggy", CharacterId: "buggy", Current: true, Note: null }] },
    { id: "suna-suna-no-mi", Name: "Suna Suna no Mi", JapaneseName: null, EnglishName: null, Meaning: null, Type: "Logia", SubType: null, DebutChapter: 170, DebutEpisode: 103, FruitDebutChapter: null, Users: [{ Name: "Crocodile", CharacterId: "crocodile", Current: true, Note: null }] },
    { id: "sube-sube-no-mi", Name: "Sube Sube no Mi", JapaneseName: null, EnglishName: null, Meaning: null, Type: "Paramecia", SubType: null, DebutChapter: 98, DebutEpisode: 45, FruitDebutChapter: null, Users: [{ Name: "Alvida", CharacterId: "alvida", Current: true, Note: null }] },
    { id: "ushi-ushi-no-mi-model-giraffe", Name: "Ushi Ushi no Mi, Model: Giraffe", JapaneseName: "ウシウシの実 モデル\"キリン\"", EnglishName: null, Meaning: null, Type: "Zoan", SubType: null, DebutChapter: 506, DebutEpisode: null, FruitDebutChapter: null, Image: "https://static.wikia.nocookie.net/onepiece/images/giraffe.png", Forms: [], Users: [] },
];

// crews and organizations of the characters above (stored out of order on purpose: the API sorts them)
const member = (CharacterId, Current = true, Note = null) => ({ CharacterId, Current, Note });
const organization = (id, Name, Kind, DebutChapter, extra = {}) => ({
    id, Name, Kind, JapaneseName: null, RomanizedName: null, EnglishName: null, DebutChapter, DebutEpisode: null, Status: "Active",
    Occupation: null, Residency: null, TotalBounty: null, TotalBountyAtLeast: false, Ships: [], Leaders: [], Affiliations: [], Members: [], ...extra,
});
const organizations = [
    organization("sun-pirates", "Sun Pirates", "crew", 25, { Status: "Disbanded", Members: [member("jinbe", false, "former")] }),
    organization("cross-guild", "Cross Guild", "organization", 1058, {
        EnglishName: "Cross Guild",
        Image: "https://static.wikia.nocookie.net/onepiece/images/cross-guild.png", // not Cloudinary: delivered as is
        Members: [member("crocodile"), member("buggy"), member("alvida")],
        Leaders: [{ Name: "Buggy", CharacterId: "buggy", Role: "Leader", Current: true }],
    }),
    organization("straw-hat-pirates", "Straw Hat Pirates", "crew", 1, {
        JapaneseName: "麦わらの一味",
        TotalBounty: 8816001000,
        TotalBountyAtLeast: true,
        Image: "https://res.cloudinary.com/demo/image/upload/v1/organizations/straw-hat-pirates.png",
        ImageFile: "Straw Hat Pirates Jolly Roger.png", // scraper leftover: must not reach the API
        OtherImageFiles: [{ Caption: "Former Jolly Roger", File: "Former.png" }],
        OtherImages: [{ Caption: "Former Jolly Roger", Image: "https://res.cloudinary.com/demo/image/upload/v1/organizations/straw-hat-pirates-former-jolly-roger.png" }],
        Ships: ["Going Merry", "Thousand Sunny"],
        Leaders: [{ Name: "Monkey D. Luffy", CharacterId: "monkey-d-luffy", Role: "Captain", Current: true }],
        Affiliations: [{ Name: "Cross Guild", OrganizationId: "cross-guild", Current: false }],
        Members: [member("monkey-d-luffy"), member("roronoa-zoro"), member("nami"), member("usopp"), member("sanji"), member("jinbe")],
    }),
    organization("baroque-works", "Baroque Works", "organization", 24, { Status: "Disbanded", Members: [member("crocodile", false, "former")] }),
];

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
const post = (body, headers = { "x-api-key": ADMIN_KEY }) => fetch(`${base}/api/v1/chapters`, { method: "POST", body, headers });

before(async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "op-api-"));
    dataFile = path.join(dir, "data.json");
    await writeFile(dataFile, JSON.stringify({ Chapters: chapters, Volumes: volumes, Arcs: arcs, Characters: characters, DevilFruits: devilFruits, Organizations: organizations }));
    uploads = [];
    ADMIN_KEY = (await createTestApiKey(memoryAuth, PEPPER, { githubId: 1, role: "admin" })).key;
    USER_KEY = (await createTestApiKey(memoryAuth, PEPPER, { githubId: 2 })).key;
    const app = createApp({
        rateLimits: HIGH_LIMITS,
        ...repositories(dataFile),
        ...keyDeps,
        imageService: fakeImageService,
        uploadMaxBytes: 1024,
    });
    await new Promise((resolve) => { server = app.listen(0, resolve); });
    base = `http://localhost:${server.address().port}`;
});
after(() => server.close());

test("GET /api/v1/chapters paginates (default 10 per page)", async () => {
    const res = await fetch(`${base}/api/v1/chapters`);
    const json = await res.json();
    assert.equal(res.status, 200);
    assert.equal(json.chapters.length, 10);
    assert.equal(json.totalItems, 25);
    assert.equal(json.pages, 3);
    assert.equal(json.currentPage, 1);
});

test("GET /api/v1/chapters last page is partial, page beyond is 404", async () => {
    const last = await (await fetch(`${base}/api/v1/chapters?page=3`)).json();
    assert.equal(last.chapters.length, 5);
    assert.equal(last.dataPerPage, 5);
    assert.equal((await fetch(`${base}/api/v1/chapters?page=4`)).status, 404);
});

test("GET /api/v1/chapters rejects invalid query params with 400", async () => {
    for (const q of ["page=0", "page=abc", "perPage=11", "volume=abc"]) {
        assert.equal((await fetch(`${base}/api/v1/chapters?${q}`)).status, 400, q);
    }
});

test("GET /api/v1/chapters?volume filters by volume number", async () => {
    const json = await (await fetch(`${base}/api/v1/chapters?volume=Volume_2`)).json();
    assert.equal(json.chapters.length, 10);
    assert.ok(json.chapters.every((c) => c.Volume === 2));
    assert.equal((await fetch(`${base}/api/v1/chapters?volume=Volume_99`)).status, 404);
});

test("GET /api/v1/chapters/:id", async () => {
    const ok = await fetch(`${base}/api/v1/chapters/id-5`);
    assert.equal(ok.status, 200);
    assert.equal((await ok.json()).Chapter, 5);
    assert.equal((await fetch(`${base}/api/v1/chapters/nope`)).status, 404);
});

test("unknown route is a JSON 404", async () => {
    const res = await fetch(`${base}/nope`);
    assert.equal(res.status, 404);
    assert.deepEqual(await res.json(), { error: "Route not found" });
});

test("POST without a key is 401, with a user key 403, with a bad key 401, and none reaches the uploader", async () => {
    const file = { content: "x".repeat(10), type: "image/png", name: "a.png" };
    assert.equal((await post(form(valid(100), file), {})).status, 401);
    assert.equal((await post(form(valid(100), file), { "x-api-key": "wrong" })).status, 401);
    assert.equal((await post(form(valid(100), file), { "x-api-key": USER_KEY })).status, 403);
    assert.equal(uploads.length, 0);
    assert.equal((await fetch(`${base}/api/v1/chapters/id-1`)).status, 200); // data untouched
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
    const res = await fetch(`${base}/api/v1/chapters`, { method: "POST", headers: { "x-api-key": ADMIN_KEY, "content-type": "application/json" }, body: "{bad" });
    assert.equal(res.status, 400);
});

test("without API key repositories or pepper: a key header is 503, no header on a write is 401 (writes stay closed)", async () => {
    const app = createApp({ rateLimits: HIGH_LIMITS, ...repositories(dataFile), imageService: fakeImageService });
    const s = await new Promise((resolve) => { const srv = app.listen(0, () => resolve(srv)); });
    const url = `http://localhost:${s.address().port}/api/v1/chapters`;
    const withKey = await fetch(url, { method: "POST", body: form(valid(300)), headers: { "x-api-key": ADMIN_KEY } });
    const withoutKey = await fetch(url, { method: "POST", body: form(valid(300)) });
    const read = await fetch(url, { headers: { "x-api-key": ADMIN_KEY } });
    s.close();
    assert.equal(withKey.status, 503);
    assert.deepEqual(await withKey.json(), { error: "API keys are not available" });
    assert.equal(withoutKey.status, 401);
    assert.equal(read.status, 503);
});

test("GET /api/v1/volumes lists volumes sorted, with the cover of their chapters", async () => {
    const res = await fetch(`${base}/api/v1/volumes`);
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

test("GET /api/v1/volumes paginates and validates", async () => {
    const page2 = await (await fetch(`${base}/api/v1/volumes?page=2`)).json();
    assert.deepEqual(page2.volumes.map((v) => v.Volume), [11, 12]);
    assert.equal(page2.dataPerPage, 2);
    assert.equal((await fetch(`${base}/api/v1/volumes?page=3`)).status, 404);
    assert.equal((await fetch(`${base}/api/v1/volumes?perPage=11`)).status, 400);
});

test("GET /api/v1/volumes/:number", async () => {
    const ok = await fetch(`${base}/api/v1/volumes/2`);
    const json = await ok.json();
    assert.equal(ok.status, 200);
    assert.equal(json.Volume, 2);
    assert.equal(json.US.Title, "US 2");
    assert.equal(json.Cover, "https://img.example/volume-2.png");
    assert.equal((await fetch(`${base}/api/v1/volumes/999`)).status, 404);
    for (const bad of ["abc", "0", "-1", "1.5"]) {
        assert.equal((await fetch(`${base}/api/v1/volumes/${bad}`)).status, 400, bad);
    }
});

test("GET /api/v1/arcs lists the arcs in story order and marks the one that is running", async () => {
    const json = await (await fetch(`${base}/api/v1/arcs`)).json();
    assert.deepEqual(json.arcs.map((a) => a.id), ["first", "second", "third"]);
    assert.deepEqual(json.arcs.map((a) => a.Ongoing), [false, false, true]);
    assert.equal(json.arcs[2].ChapterEnd, null);
    assert.equal(json.totalItems, 3);
});

test("GET /api/v1/arcs?saga= filters (any case) and 404s when nothing matches", async () => {
    const json = await (await fetch(`${base}/api/v1/arcs?saga=second`)).json();
    assert.deepEqual(json.arcs.map((a) => a.id), ["second", "third"]);
    assert.equal((await fetch(`${base}/api/v1/arcs?saga=Nope`)).status, 404);
});

test("GET /api/v1/arcs/:id returns the arc; unknown ids are 404 and malformed ids are 400", async () => {
    const res = await fetch(`${base}/api/v1/arcs/second`);
    assert.equal(res.status, 200);
    assert.equal((await res.json()).Arc, "Second Arc");
    assert.equal((await fetch(`${base}/api/v1/arcs/missing`)).status, 404);
    assert.equal((await fetch(`${base}/api/v1/arcs/Not_An_Id`)).status, 400);
});

test("GET /api/v1/arcs/:id/chapters and /api/v1/chapters?arc= list the chapters of the arc", async () => {
    const byPath = await (await fetch(`${base}/api/v1/arcs/second/chapters`)).json();
    assert.equal(byPath.totalItems, 10);
    assert.deepEqual(byPath.chapters.map((c) => c.Chapter), [11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);

    const byQuery = await (await fetch(`${base}/api/v1/chapters?arc=second`)).json();
    assert.deepEqual(byQuery.chapters.map((c) => c.Chapter), byPath.chapters.map((c) => c.Chapter));

    const running = await (await fetch(`${base}/api/v1/arcs/third/chapters?perPage=10`)).json();
    // no upper limit: it starts at 21 and also takes the chapters that other tests added later
    assert.deepEqual(running.chapters.slice(0, 5).map((c) => c.Chapter), [21, 22, 23, 24, 25]);
    assert.ok(running.totalItems >= 5);
    assert.equal((await fetch(`${base}/api/v1/arcs/third/chapters?page=2&perPage=3`)).status, 200);
    assert.equal((await fetch(`${base}/api/v1/arcs/missing/chapters`)).status, 404);
});

test("chapters come with their arc and saga, and volume and arc filters are exclusive", async () => {
    const json = await (await fetch(`${base}/api/v1/chapters?page=2`)).json();
    const chapter = json.chapters.find((c) => c.Chapter === 11);
    assert.equal(chapter.Arc, "Second Arc");
    assert.equal(chapter.ArcId, "second");
    assert.equal(chapter.Saga, "Second");

    const res = await fetch(`${base}/api/v1/chapters?volume=Volume_1&arc=first`);
    assert.equal(res.status, 400);
    assert.match((await res.json()).error, /either volume or arc/);
});

test("without arcs in the file the endpoints answer 404 and chapters have no arc", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "op-noarcs-"));
    const file = path.join(dir, "data.json");
    await writeFile(file, JSON.stringify({ Chapters: chapters }));
    const app = createApp({ rateLimits: HIGH_LIMITS, ...repositories(file), imageService: fakeImageService, ...keyDeps });
    const s = await new Promise((resolve) => { const srv = app.listen(0, () => resolve(srv)); });
    const url = `http://localhost:${s.address().port}`;
    const arcsRes = await fetch(`${url}/api/v1/arcs`);
    const charsRes = await fetch(`${url}/api/v1/characters`);
    const chapter = (await (await fetch(`${url}/api/v1/chapters`)).json()).chapters[0];
    s.close();
    assert.equal(arcsRes.status, 404);
    assert.equal(charsRes.status, 404);
    assert.equal(chapter.Arc, undefined);
});

test("GET /api/v1/characters lists sorted by Name and paginates", async () => {
    const res = await fetch(`${base}/api/v1/characters`);
    const json = await res.json();
    assert.equal(res.status, 200);
    assert.equal(json.characters.length, 10);
    assert.equal(json.totalItems, 13);
    assert.equal(json.pages, 2);
    assert.equal(json.dataPerPage, 10);
    assert.equal(json.currentPage, 1);
    assert.equal(json.characters[0].Name, "Alvida");

    const page2 = await (await fetch(`${base}/api/v1/characters?page=2`)).json();
    assert.deepEqual(page2.characters.map((c) => c.Name), ["Sanji", "Silvers Rayleigh", "Usopp"]);
    assert.equal(page2.dataPerPage, 3);
    assert.equal((await fetch(`${base}/api/v1/characters?page=3`)).status, 404);
});

test("GET /api/v1/characters filters by name, status, devilFruit, affiliation and combines them", async () => {
    // name searches Name, Epithet and Alias (case-insensitive)
    const byAlias = await (await fetch(`${base}/api/v1/characters?name=lucy`)).json();
    assert.deepEqual(byAlias.characters.map((c) => c.id), ["monkey-d-luffy"]);
    const byEpithet = await (await fetch(`${base}/api/v1/characters?name=PIRATE%20HUNTER`)).json();
    assert.deepEqual(byEpithet.characters.map((c) => c.id), ["roronoa-zoro"]);

    const deceased = await (await fetch(`${base}/api/v1/characters?status=deceased`)).json();
    assert.deepEqual(deceased.characters.map((c) => c.id), ["portgas-d-ace"]);

    const withFruit = await (await fetch(`${base}/api/v1/characters?devilFruit=true`)).json();
    assert.equal(withFruit.totalItems, 6);
    assert.ok(withFruit.characters.every((c) => c.DevilFruits.length > 0));

    const withoutFruit = await (await fetch(`${base}/api/v1/characters?devilFruit=false`)).json();
    assert.equal(withoutFruit.totalItems, 7);
    assert.ok(withoutFruit.characters.every((c) => c.DevilFruits.length === 0));

    const byAffiliation = await (await fetch(`${base}/api/v1/characters?affiliation=cross%20guild`)).json();
    assert.deepEqual(byAffiliation.characters.map((c) => c.id), ["alvida", "buggy", "crocodile"]);

    const combined = await (await fetch(`${base}/api/v1/characters?affiliation=emperors&devilFruit=true&status=alive`)).json();
    assert.deepEqual(combined.characters.map((c) => c.id), ["buggy", "monkey-d-luffy"]);
});

test("GET /api/v1/characters?sort=bounty sorts highest first and puts Bounty: null last", async () => {
    const page1 = await (await fetch(`${base}/api/v1/characters?sort=bounty`)).json();
    assert.equal(page1.characters[0].id, "buggy");
    assert.equal(page1.characters[1].id, "monkey-d-luffy");

    const page2 = await (await fetch(`${base}/api/v1/characters?sort=bounty&page=2`)).json();
    assert.equal(page2.characters.at(-1).id, "silvers-rayleigh");
    assert.equal(page2.characters.at(-1).Bounty, null);
});

test("GET /api/v1/characters filters by fruit (current and former users), fruitType, arc, saga and bounty range", async () => {
    const ids = async (query) => (await (await fetch(`${base}/api/v1/characters?${query}`)).json()).characters.map((c) => c.id);

    assert.deepEqual(await ids("fruit=mera-mera-no-mi"), ["portgas-d-ace", "sabo"]); // former and current user
    assert.deepEqual(await ids("fruit=MERA-mera-no-mi"), ["portgas-d-ace", "sabo"]);
    assert.deepEqual(await ids("fruitType=Logia"), ["crocodile", "portgas-d-ace", "sabo"]);
    assert.deepEqual(await ids("fruitType=zoan"), ["monkey-d-luffy"]); // case-insensitive
    assert.deepEqual(await ids("arc=first"), ["alvida", "buggy", "monkey-d-luffy", "nami", "roronoa-zoro"]);
    assert.deepEqual(await ids("arc=third"), ["arlong", "crocodile", "jinbe", "usopp"]);
    assert.deepEqual(await ids("saga=first"), ["alvida", "buggy", "monkey-d-luffy", "nami", "roronoa-zoro"]);
    assert.deepEqual(await ids("saga=SECOND&fruitType=logia"), ["crocodile", "portgas-d-ace", "sabo"]);
    assert.deepEqual(await ids("minBounty=3000000000"), ["buggy", "monkey-d-luffy"]);
    assert.deepEqual(await ids("maxBounty=20000000"), ["alvida", "arlong"]); // Bounty: null is excluded
    assert.deepEqual(await ids("minBounty=550000000&maxBounty=602000000"), ["portgas-d-ace", "sabo"]);
});

test("GET /api/v1/characters combines the new filters and answers 404/400 for bad ones", async () => {
    const ids = async (query) => (await (await fetch(`${base}/api/v1/characters?${query}`)).json()).characters.map((c) => c.id);
    assert.deepEqual(await ids("fruitType=Logia&minBounty=600000000"), ["crocodile", "sabo"]);
    assert.deepEqual(await ids("arc=second&fruit=mera-mera-no-mi&status=alive"), ["sabo"]);

    const noFruit = await fetch(`${base}/api/v1/characters?fruit=missing-no-mi`);
    assert.equal(noFruit.status, 404);
    assert.equal((await noFruit.json()).error, "devil fruit missing-no-mi not found");
    const noArc = await fetch(`${base}/api/v1/characters?arc=missing`);
    assert.equal(noArc.status, 404);
    assert.equal((await noArc.json()).error, "arc missing not found");
    // a filter without results is a different 404
    const empty = await fetch(`${base}/api/v1/characters?fruit=gomu-gomu-no-mi&status=deceased`);
    assert.equal(empty.status, 404);
    assert.equal((await empty.json()).error, "No items found");

    const range = await fetch(`${base}/api/v1/characters?minBounty=10&maxBounty=5`);
    assert.equal(range.status, 400);
    assert.equal((await range.json()).error, "minBounty must be less than or equal to maxBounty");
    for (const q of ["fruitType=Fuego", "minBounty=-1", "maxBounty=1.5", "arc=Not_An_Id", "fruit=Not_An_Id", "saga="]) {
        assert.equal((await fetch(`${base}/api/v1/characters?${q}`)).status, 400, q);
    }
});

test("GET /api/v1/arcs/:id/characters returns the same as /characters?arc=", async () => {
    const byPath = await (await fetch(`${base}/api/v1/arcs/first/characters`)).json();
    const byQuery = await (await fetch(`${base}/api/v1/characters?arc=first`)).json();
    assert.deepEqual(byPath, byQuery);
    assert.equal(byPath.totalItems, 5);

    const sorted = await (await fetch(`${base}/api/v1/arcs/first/characters?sort=bounty&perPage=2`)).json();
    assert.deepEqual(sorted.characters.map((c) => c.id), ["buggy", "monkey-d-luffy"]);
    assert.equal(sorted.pages, 3);

    const missing = await fetch(`${base}/api/v1/arcs/missing/characters`);
    assert.equal(missing.status, 404);
    assert.equal((await missing.json()).error, "arc missing not found");
    assert.equal((await fetch(`${base}/api/v1/arcs/Not_An_Id/characters`)).status, 400);
    assert.equal((await fetch(`${base}/api/v1/arcs/first/characters?sort=edad`)).status, 400);
});

test("GET /api/v1/arcs/:id/characters answers 404 No items found for an arc without characters", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "op-arcchars-"));
    const file = path.join(dir, "data.json");
    await writeFile(file, JSON.stringify({ Arcs: arcs, Characters: [characters[1]] }));
    const app = createApp({ rateLimits: HIGH_LIMITS, ...repositories(file), imageService: fakeImageService, ...keyDeps });
    const s = await new Promise((resolve) => { const srv = app.listen(0, () => resolve(srv)); });
    const res = await fetch(`http://localhost:${s.address().port}/api/v1/arcs/third/characters`);
    s.close();
    assert.equal(res.status, 404);
    assert.equal((await res.json()).error, "No items found");
});

test("GET /api/v1/characters/:id returns character with DebutArc, and DebutArc is null when there are no arcs", async () => {
    const res = await fetch(`${base}/api/v1/characters/portgas-d-ace`);
    const ace = await res.json();
    assert.equal(res.status, 200);
    assert.deepEqual(ace.DebutArc, { id: "second", Arc: "Second Arc", Saga: "Second" });
    assert.deepEqual(ace.DevilFruits, [
        { id: "mera-mera-no-mi", Name: "Mera Mera no Mi", EnglishName: "Flame-Flame Fruit", Meaning: "Sound of fire burning", Type: "Logia", SubType: null, Current: false },
    ]);

    assert.equal((await fetch(`${base}/api/v1/characters/missing`)).status, 404);
    assert.equal((await fetch(`${base}/api/v1/characters/Not_An_Id`)).status, 400);

    const dir = await mkdtemp(path.join(os.tmpdir(), "op-chars-noarcs-"));
    const file = path.join(dir, "data.json");
    await writeFile(file, JSON.stringify({ Characters: [characters[1]] }));
    const app = createApp({ rateLimits: HIGH_LIMITS, ...repositories(file), imageService: fakeImageService, ...keyDeps });
    const s = await new Promise((resolve) => { const srv = app.listen(0, () => resolve(srv)); });
    const charNoArcs = await (await fetch(`http://localhost:${s.address().port}/api/v1/characters/monkey-d-luffy`)).json();
    s.close();
    assert.equal(charNoArcs.DebutArc, null);
    assert.deepEqual(charNoArcs.DevilFruits, []);
});

test("GET /api/v1/characters validates query params (400) and 404s when no match", async () => {
    for (const q of ["devilFruit=quizas", "sort=edad", "page=0", "perPage=11"]) {
        assert.equal((await fetch(`${base}/api/v1/characters?${q}`)).status, 400, q);
    }
    assert.equal((await fetch(`${base}/api/v1/characters?name=does-not-exist`)).status, 404);
});

test("GET /api/v1/devil-fruits lists sorted by Name and paginates", async () => {
    const res = await fetch(`${base}/api/v1/devil-fruits`);
    const json = await res.json();
    assert.equal(res.status, 200);
    assert.deepEqual(json.devilFruits.map((f) => f.id), ["bara-bara-no-mi", "gomu-gomu-no-mi", "mera-mera-no-mi", "sube-sube-no-mi", "suna-suna-no-mi", "ushi-ushi-no-mi-model-giraffe"]);
    assert.equal(json.totalItems, 6);
    assert.equal(json.pages, 1);
    assert.equal(json.currentPage, 1);

    const page2 = await (await fetch(`${base}/api/v1/devil-fruits?perPage=4&page=2`)).json();
    assert.deepEqual(page2.devilFruits.map((f) => f.id), ["suna-suna-no-mi", "ushi-ushi-no-mi-model-giraffe"]);
    assert.equal(page2.pages, 2);
    assert.equal((await fetch(`${base}/api/v1/devil-fruits?page=3`)).status, 404);
});

test("GET /api/v1/devil-fruits filters by type, subType, name, hasUser and combines them", async () => {
    const ids = async (query) => (await (await fetch(`${base}/api/v1/devil-fruits?${query}`)).json()).devilFruits.map((f) => f.id);
    assert.deepEqual(await ids("type=zoan"), ["gomu-gomu-no-mi", "ushi-ushi-no-mi-model-giraffe"]);
    assert.deepEqual(await ids("type=LOGIA"), ["mera-mera-no-mi", "suna-suna-no-mi"]);
    assert.deepEqual(await ids("subType=mythical"), ["gomu-gomu-no-mi"]);
    assert.deepEqual(await ids("name=gum-gum"), ["gomu-gomu-no-mi"]); // EnglishName
    assert.deepEqual(await ids("name=rubber"), ["gomu-gomu-no-mi"]); // Meaning
    assert.deepEqual(await ids("name=" + encodeURIComponent("キリン")), ["ushi-ushi-no-mi-model-giraffe"]); // JapaneseName
    assert.deepEqual(await ids("name=bara"), ["bara-bara-no-mi"]); // Name
    assert.deepEqual(await ids("hasUser=true"), ["bara-bara-no-mi", "gomu-gomu-no-mi", "mera-mera-no-mi", "sube-sube-no-mi", "suna-suna-no-mi"]);
    assert.deepEqual(await ids("hasUser=false"), ["ushi-ushi-no-mi-model-giraffe"]);
    assert.deepEqual(await ids("type=Logia&hasUser=true&name=suna"), ["suna-suna-no-mi"]);
});

test("GET /api/v1/devil-fruits?sort=debut orders by DebutChapter ascending", async () => {
    const json = await (await fetch(`${base}/api/v1/devil-fruits?sort=debut`)).json();
    assert.deepEqual(json.devilFruits.map((f) => f.DebutChapter), [1, 9, 98, 158, 170, 506]);
});

test("GET /api/v1/devil-fruits delivers reduced images with the original, and leaves wiki URLs and missing images alone", async () => {
    const json = await (await fetch(`${base}/api/v1/devil-fruits`)).json();
    const byId = Object.fromEntries(json.devilFruits.map((f) => [f.id, f]));
    const gomu = byId["gomu-gomu-no-mi"];
    assert.equal(gomu.ImageOriginal, "https://res.cloudinary.com/demo/image/upload/v1/devil-fruits/gomu-gomu-no-mi.png");
    assert.equal(gomu.Image, "https://res.cloudinary.com/demo/image/upload/c_limit,w_600,q_auto,f_auto/v1/devil-fruits/gomu-gomu-no-mi.png");
    assert.deepEqual(gomu.Forms[0], {
        Name: "Gear Fifth",
        Image: "https://res.cloudinary.com/demo/image/upload/c_limit,w_600,q_auto,f_auto/v1/devil-fruits/gomu-gomu-no-mi-gear-fifth.png",
        ImageOriginal: "https://res.cloudinary.com/demo/image/upload/v1/devil-fruits/gomu-gomu-no-mi-gear-fifth.png",
    });
    assert.deepEqual(gomu.Forms[1], { Name: "No Image Form", Image: null });
    assert.equal(byId["mera-mera-no-mi"].Image, null);
    assert.equal("ImageOriginal" in byId["mera-mera-no-mi"], false);
    assert.equal(byId["ushi-ushi-no-mi-model-giraffe"].Image, "https://static.wikia.nocookie.net/onepiece/images/giraffe.png");
    assert.equal("ImageOriginal" in byId["ushi-ushi-no-mi-model-giraffe"], false);
});

test("GET /api/v1/devil-fruits/:id returns the fruit with its Users in order", async () => {
    const res = await fetch(`${base}/api/v1/devil-fruits/mera-mera-no-mi`);
    const mera = await res.json();
    assert.equal(res.status, 200);
    assert.equal(mera.Name, "Mera Mera no Mi");
    assert.deepEqual(mera.Users, [{ Name: "Sabo", CharacterId: "sabo", Current: true, Note: null }, { Name: "Portgas D. Ace", CharacterId: "portgas-d-ace", Current: false, Note: null }]);
    assert.deepEqual(mera.Forms, []);

    const gomu = await (await fetch(`${base}/api/v1/devil-fruits/gomu-gomu-no-mi`)).json();
    assert.match(gomu.ImageOriginal, /^https:\/\/res\.cloudinary\.com\//);
});

test("GET /api/v1/devil-fruits validates params (400) and answers 404 for unknown ids and empty filters", async () => {
    for (const q of ["type=Fuego", "hasUser=quizas", "sort=edad", "page=0", "perPage=11"]) {
        assert.equal((await fetch(`${base}/api/v1/devil-fruits?${q}`)).status, 400, q);
    }
    assert.equal((await fetch(`${base}/api/v1/devil-fruits/Not_An_Id`)).status, 400);
    assert.equal((await fetch(`${base}/api/v1/devil-fruits/missing-no-mi`)).status, 404);
    const empty = await fetch(`${base}/api/v1/devil-fruits?name=does-not-exist`);
    assert.equal(empty.status, 404);
    assert.equal((await empty.json()).error, "No items found");
    assert.equal((await fetch(`${base}/api/v1/devil-fruits?type=Logia&subType=Mythical`)).status, 404);
});

// ---- organizations ----

const orgIds = async (query = "") => (await (await fetch(`${base}/api/v1/organizations?${query}`)).json()).organizations.map((o) => o.id);

test("GET /api/v1/organizations lists sorted by Name with the member counts and without the Members list, and paginates", async () => {
    const res = await fetch(`${base}/api/v1/organizations`);
    const json = await res.json();
    assert.equal(res.status, 200);
    assert.deepEqual(json.organizations.map((o) => o.id), ["baroque-works", "cross-guild", "straw-hat-pirates", "sun-pirates"]);
    assert.equal(json.totalItems, 4);
    assert.equal(json.pages, 1);
    assert.equal(json.currentPage, 1);
    assert.equal(json.dataPerPage, 4);

    const straw = json.organizations.find((o) => o.id === "straw-hat-pirates");
    assert.equal(straw.MemberCount, 6);
    assert.equal(straw.CurrentMemberCount, 6);
    assert.equal("Members" in straw, false);
    const sun = json.organizations.find((o) => o.id === "sun-pirates");
    assert.equal(sun.MemberCount, 1);
    assert.equal(sun.CurrentMemberCount, 0);

    const page2 = await (await fetch(`${base}/api/v1/organizations?perPage=3&page=2`)).json();
    assert.deepEqual(page2.organizations.map((o) => o.id), ["sun-pirates"]);
    assert.equal((await fetch(`${base}/api/v1/organizations?page=3`)).status, 404);
});

test("GET /api/v1/organizations delivers Image reduced with ImageOriginal, also for the other images", async () => {
    const { organizations: list } = await (await fetch(`${base}/api/v1/organizations`)).json();
    const byId = Object.fromEntries(list.map((o) => [o.id, o]));
    const straw = byId["straw-hat-pirates"];
    assert.equal(straw.Image, "https://res.cloudinary.com/demo/image/upload/c_limit,w_600,q_auto,f_auto/v1/organizations/straw-hat-pirates.png");
    assert.equal(straw.ImageOriginal, "https://res.cloudinary.com/demo/image/upload/v1/organizations/straw-hat-pirates.png");
    assert.deepEqual(straw.OtherImages, [{
        Caption: "Former Jolly Roger",
        Image: "https://res.cloudinary.com/demo/image/upload/c_limit,w_600,q_auto,f_auto/v1/organizations/straw-hat-pirates-former-jolly-roger.png",
        ImageOriginal: "https://res.cloudinary.com/demo/image/upload/v1/organizations/straw-hat-pirates-former-jolly-roger.png",
    }]);
    assert.equal("ImageFile" in straw || "OtherImageFiles" in straw, false);
    // no image: null, no ImageOriginal, empty OtherImages
    assert.equal(byId["sun-pirates"].Image, null);
    assert.equal("ImageOriginal" in byId["sun-pirates"], false);
    assert.deepEqual(byId["sun-pirates"].OtherImages, []);
    // an image that is not from Cloudinary is left alone
    assert.equal(byId["cross-guild"].Image, "https://static.wikia.nocookie.net/onepiece/images/cross-guild.png");
    assert.equal("ImageOriginal" in byId["cross-guild"], false);
});

test("GET /api/v1/organizations/:id delivers the reduced image and the original", async () => {
    const json = await (await fetch(`${base}/api/v1/organizations/straw-hat-pirates`)).json();
    assert.match(json.Image, /\/c_limit,w_600,q_auto,f_auto\/v1\/organizations\/straw-hat-pirates\.png$/);
    assert.equal(json.ImageOriginal, "https://res.cloudinary.com/demo/image/upload/v1/organizations/straw-hat-pirates.png");
    assert.equal(json.OtherImages[0].ImageOriginal, "https://res.cloudinary.com/demo/image/upload/v1/organizations/straw-hat-pirates-former-jolly-roger.png");
    const none = await (await fetch(`${base}/api/v1/organizations/sun-pirates`)).json();
    assert.equal(none.Image, null);
    assert.equal("ImageOriginal" in none, false);
    assert.deepEqual(none.OtherImages, []);
});

test("GET /api/v1/organizations filters by kind, name, status and combines them", async () => {
    assert.deepEqual(await orgIds("kind=crew"), ["straw-hat-pirates", "sun-pirates"]);
    assert.deepEqual(await orgIds("kind=ORGANIZATION"), ["baroque-works", "cross-guild"]);
    assert.deepEqual(await orgIds("name=works"), ["baroque-works"]);
    assert.deepEqual(await orgIds("name=%E9%BA%A6"), ["straw-hat-pirates"]); // JapaneseName
    assert.deepEqual(await orgIds("name=cross"), ["cross-guild"]); // Name and EnglishName
    assert.deepEqual(await orgIds("status=disbanded"), ["baroque-works", "sun-pirates"]);
    assert.deepEqual(await orgIds("kind=crew&status=DISBANDED"), ["sun-pirates"]);
    assert.deepEqual(await orgIds("kind=organization&status=active&name=guild"), ["cross-guild"]);

    const empty = await fetch(`${base}/api/v1/organizations?kind=crew&name=guild`);
    assert.equal(empty.status, 404);
    assert.equal((await empty.json()).error, "No items found");
});

test("GET /api/v1/organizations sorts by name (default), debut chapter and current members", async () => {
    assert.deepEqual(await orgIds("sort=name"), ["baroque-works", "cross-guild", "straw-hat-pirates", "sun-pirates"]);
    assert.deepEqual(await orgIds("sort=debut"), ["straw-hat-pirates", "baroque-works", "sun-pirates", "cross-guild"]);
    // most current members first; a tie (0 and 0) is ordered by Name
    assert.deepEqual(await orgIds("sort=members"), ["straw-hat-pirates", "cross-guild", "baroque-works", "sun-pirates"]);
});

test("GET /api/v1/organizations validates query params (400)", async () => {
    for (const q of ["kind=gang", "sort=size", "page=0", "perPage=11", "name=", "status="]) {
        assert.equal((await fetch(`${base}/api/v1/organizations?${q}`)).status, 400, q);
    }
});

test("GET /api/v1/organizations/:id returns the organization and 404s or 400s on a bad id", async () => {
    const res = await fetch(`${base}/api/v1/organizations/straw-hat-pirates`);
    const json = await res.json();
    assert.equal(res.status, 200);
    assert.equal(json.Kind, "crew");
    assert.equal(json.TotalBounty, 8816001000);
    assert.equal(json.TotalBountyAtLeast, true);
    assert.deepEqual(json.Ships, ["Going Merry", "Thousand Sunny"]);
    assert.deepEqual(json.Leaders, [{ Name: "Monkey D. Luffy", CharacterId: "monkey-d-luffy", Role: "Captain", Current: true }]);
    assert.deepEqual(json.Affiliations, [{ Name: "Cross Guild", OrganizationId: "cross-guild", Current: false }]);
    assert.equal(json.MemberCount, 6);
    assert.equal("Members" in json, false);

    const missing = await fetch(`${base}/api/v1/organizations/missing`);
    assert.equal(missing.status, 404);
    assert.equal((await missing.json()).error, "organization missing not found");
    assert.equal((await fetch(`${base}/api/v1/organizations/Not_An_Id`)).status, 400);
});

test("GET /api/v1/organizations/:id/members returns all the members, only the current or only the former ones", async () => {
    const members = async (id, query = "") => (await (await fetch(`${base}/api/v1/organizations/${id}/members?${query}`)).json()).characters;

    const all = await members("cross-guild");
    assert.deepEqual(all.map((c) => c.id), ["alvida", "buggy", "crocodile"]);
    assert.deepEqual(all.find((c) => c.id === "crocodile").Organizations, [
        { id: "cross-guild", Name: "Cross Guild", Kind: "organization", Current: true },
        { id: "baroque-works", Name: "Baroque Works", Kind: "organization", Current: false },
    ]);

    // the former members are included by default, with their Current flag
    assert.deepEqual((await members("sun-pirates")).map((c) => c.id), ["jinbe"]);
    assert.deepEqual((await members("baroque-works", "current=false")).map((c) => c.id), ["crocodile"]);
    assert.deepEqual((await members("straw-hat-pirates", "current=true&perPage=3&page=2")).map((c) => c.id), ["roronoa-zoro", "sanji", "usopp"]);
    assert.deepEqual((await members("straw-hat-pirates", "sort=bounty&perPage=2")).map((c) => c.id), ["monkey-d-luffy", "roronoa-zoro"]);

    const noCurrent = await fetch(`${base}/api/v1/organizations/baroque-works/members?current=true`);
    assert.equal(noCurrent.status, 404);
    assert.equal((await noCurrent.json()).error, "No items found");

    const missing = await fetch(`${base}/api/v1/organizations/missing/members`);
    assert.equal(missing.status, 404);
    assert.equal((await missing.json()).error, "organization missing not found");
    for (const [id, q] of [["Not_An_Id", ""], ["cross-guild", "current=maybe"], ["cross-guild", "sort=age"], ["cross-guild", "perPage=11"]]) {
        assert.equal((await fetch(`${base}/api/v1/organizations/${id}/members?${q}`)).status, 400, `${id}?${q}`);
    }
});

test("GET /api/v1/characters filters by organization, combines it with other filters and 404s on an unknown one", async () => {
    const ids = async (query) => (await (await fetch(`${base}/api/v1/characters?${query}`)).json()).characters.map((c) => c.id);

    assert.deepEqual(await ids("organization=cross-guild"), ["alvida", "buggy", "crocodile"]);
    assert.deepEqual(await ids("organization=CROSS-guild"), ["alvida", "buggy", "crocodile"]);
    assert.deepEqual(await ids("organization=baroque-works"), ["crocodile"]); // former members too
    assert.deepEqual(await ids("organization=cross-guild&fruitType=Logia"), ["crocodile"]);
    assert.deepEqual(await ids("organization=straw-hat-pirates&minBounty=1000000000"), ["jinbe", "monkey-d-luffy", "roronoa-zoro", "sanji"]);
    assert.deepEqual(await ids("organization=straw-hat-pirates&minBounty=1000000000&sort=bounty"), ["monkey-d-luffy", "roronoa-zoro", "jinbe", "sanji"]);

    const unknown = await fetch(`${base}/api/v1/characters?organization=missing-crew`);
    assert.equal(unknown.status, 404);
    assert.equal((await unknown.json()).error, "organization missing-crew not found");
    const empty = await fetch(`${base}/api/v1/characters?organization=sun-pirates&status=deceased`);
    assert.equal(empty.status, 404);
    assert.equal((await empty.json()).error, "No items found");
    assert.equal((await fetch(`${base}/api/v1/characters?organization=Not_An_Id`)).status, 400);
});

test("characters carry Organizations (current first, then by name) and [] when they have none", async () => {
    const croc = await (await fetch(`${base}/api/v1/characters/crocodile`)).json();
    assert.deepEqual(croc.Organizations, [
        { id: "cross-guild", Name: "Cross Guild", Kind: "organization", Current: true },
        { id: "baroque-works", Name: "Baroque Works", Kind: "organization", Current: false },
    ]);
    const jinbe = await (await fetch(`${base}/api/v1/characters/jinbe`)).json();
    assert.deepEqual(jinbe.Organizations, [
        { id: "straw-hat-pirates", Name: "Straw Hat Pirates", Kind: "crew", Current: true },
        { id: "sun-pirates", Name: "Sun Pirates", Kind: "crew", Current: false },
    ]);
    assert.deepEqual(jinbe.Affiliations, ["Straw Hat Pirates", "Sun Pirates (former)"]); // the text list does not change
    assert.deepEqual((await (await fetch(`${base}/api/v1/characters/sabo`)).json()).Organizations, []);

    const list = await (await fetch(`${base}/api/v1/characters?perPage=10`)).json();
    assert.ok(list.characters.every((c) => Array.isArray(c.Organizations)));
});

test("a data file without Organizations gives 404 on the organization endpoints and [] in the characters", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "op-orgs-empty-"));
    const file = path.join(dir, "data.json");
    await writeFile(file, JSON.stringify({ Characters: [characters[1]] }));
    const app = createApp({ rateLimits: HIGH_LIMITS, ...repositories(file), imageService: fakeImageService, ...keyDeps });
    const s = await new Promise((resolve) => { const srv = app.listen(0, () => resolve(srv)); });
    const url = `http://localhost:${s.address().port}`;
    const list = await fetch(`${url}/api/v1/organizations`);
    const members = await fetch(`${url}/api/v1/organizations/cross-guild/members`);
    const character = await (await fetch(`${url}/api/v1/characters/monkey-d-luffy`)).json();
    s.close();
    assert.equal(list.status, 404);
    assert.equal((await list.json()).error, "No items found");
    assert.equal(members.status, 404);
    assert.deepEqual(character.Organizations, []);
});

test("GET / lists the organization urls", async () => {
    const json = await (await fetch(`${base}/`)).json();
    const urls = json.urls.map((item) => item.url);
    for (const suffix of ["/api/v1/organizations", "/api/v1/organizations/:id", "/api/v1/organizations/:id/members"]) {
        assert.ok(urls.some((url) => url.endsWith(suffix)), suffix);
    }
});

test("GET / lists the devil fruit urls", async () => {
    const json = await (await fetch(`${base}/`)).json();
    const urls = json.urls.map((item) => item.url);
    assert.ok(urls.some((url) => url.endsWith("/api/v1/devil-fruits")));
    assert.ok(urls.some((url) => url.endsWith("/api/v1/devil-fruits/:id")));
});

// ---- versioning, CORS, security headers, health and HTTP cache ----

test("routes are versioned: /api/v1/chapters is 200 and the old /api/chapters is 404", async () => {
    assert.equal((await fetch(`${base}/api/v1/chapters`)).status, 200);
    const old = await fetch(`${base}/api/chapters`);
    assert.equal(old.status, 404);
    assert.deepEqual(await old.json(), { error: "Route not found" });
});

test("GET / announces the version", async () => {
    assert.equal((await (await fetch(`${base}/`)).json()).version, "v1");
});

test("GET /api/v1/arcs sends CORS and security headers", async () => {
    const res = await fetch(`${base}/api/v1/arcs`, { headers: { Origin: "https://example.com" } });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("access-control-allow-origin"), "*");
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    assert.equal(res.headers.get("cross-origin-resource-policy"), "cross-origin");
    assert.equal(res.headers.get("x-powered-by"), null);
});

test("OPTIONS /api/v1/arcs (preflight) is 204 and only allows reads", async () => {
    const res = await fetch(`${base}/api/v1/arcs`, {
        method: "OPTIONS",
        headers: { Origin: "https://example.com", "Access-Control-Request-Method": "GET" },
    });
    assert.equal(res.status, 204);
    assert.equal(res.headers.get("access-control-allow-origin"), "*");
    assert.equal(res.headers.get("access-control-allow-methods"), "GET,HEAD,OPTIONS");
});

test("POST /api/v1/chapters is not opened to other origins", async () => {
    const res = await post(form({}), { "x-api-key": ADMIN_KEY, Origin: "https://example.com" });
    assert.equal(res.status, 400); // reached the validation, nothing was written
    assert.equal(res.headers.get("access-control-allow-origin"), null);
});

test("GET /api/v1/volumes is cacheable and revalidates with the ETag (304)", async () => {
    const res = await fetch(`${base}/api/v1/volumes`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "public, max-age=300, stale-while-revalidate=86400");
    const etag = res.headers.get("etag");
    assert.ok(etag);
    // fetch() adds `Cache-Control: no-cache` to a request with If-None-Match, and Express then never answers 304;
    // sending our own Cache-Control keeps it out (a browser's HTTP cache revalidates without that header)
    const again = await fetch(`${base}/api/v1/volumes`, { headers: { "If-None-Match": etag, "Cache-Control": "max-age=0" } });
    assert.equal(again.status, 304);
    assert.equal(again.headers.get("cache-control"), "public, max-age=300, stale-while-revalidate=86400");
});

test("errors, writes and unknown routes are never cached", async () => {
    const notFoundRes = await fetch(`${base}/api/v1/volumes/999`);
    assert.equal(notFoundRes.status, 404);
    assert.equal(notFoundRes.headers.get("cache-control"), "no-store");
    const badRes = await fetch(`${base}/api/v1/volumes/abc`);
    assert.equal(badRes.status, 400);
    assert.equal(badRes.headers.get("cache-control"), "no-store");
    const postRes = await post(form({}));
    assert.equal(postRes.status, 400);
    assert.equal(postRes.headers.get("cache-control"), "no-store");
    assert.equal((await fetch(`${base}/nope`)).headers.get("cache-control"), "no-store");
});

test("CACHE_MAX_AGE is configurable through createApp", async () => {
    await withApp({ cacheMaxAge: 60 }, async (url) => {
        const res = await fetch(`${url}/api/v1/arcs`);
        assert.equal(res.headers.get("cache-control"), "public, max-age=60, stale-while-revalidate=86400");
    });
});

// starts a throwaway app (sharing the data file of the main one) with overrides, e.g. a fake healthCheck
async function withApp(overrides, run) {
    const app = createApp({ rateLimits: HIGH_LIMITS, ...repositories(dataFile), imageService: fakeImageService, ...keyDeps, ...overrides });
    const srv = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
    try {
        await run(`http://localhost:${srv.address().port}`);
    } finally {
        srv.close();
    }
}

test("GET /health is 200 with status, database, rateLimit, integer uptime and version; not cached; CORS open", async () => {
    await withApp({ healthCheck: async () => {}, healthDatabase: "postgres" }, async (url) => {
        const res = await fetch(`${url}/health`, { headers: { Origin: "https://example.com" } });
        assert.equal(res.status, 200);
        assert.equal(res.headers.get("cache-control"), "no-store");
        assert.equal(res.headers.get("access-control-allow-origin"), "*");
        const json = await res.json();
        assert.deepEqual(Object.keys(json).sort(), ["database", "rateLimit", "status", "uptime", "version"]);
        assert.equal(json.status, "ok");
        assert.equal(json.database, "postgres");
        assert.equal(json.version, "v1");
        assert.ok(Number.isInteger(json.uptime) && json.uptime >= 0);
    });
});

test("GET /health is 503 without the error message when the check throws", async () => {
    const secret = "password authentication failed for user secret_user";
    const logged = [];
    const original = console.error;
    console.error = (...args) => logged.push(args);
    try {
        await withApp({ healthCheck: async () => { throw new Error(secret); }, healthDatabase: "postgres" }, async (url) => {
            const res = await fetch(`${url}/health`);
            assert.equal(res.status, 503);
            assert.equal(res.headers.get("cache-control"), "no-store");
            const text = await res.text();
            assert.deepEqual(JSON.parse(text), { status: "error", database: "postgres" });
            assert.ok(!text.includes(secret));
        });
    } finally {
        console.error = original;
    }
    assert.ok(logged.length > 0); // the detail went to the server log
});

test("GET /health is 503 when the check takes longer than the (injected) time limit", async () => {
    const original = console.error;
    console.error = () => {};
    try {
        const slow = () => new Promise((resolve) => setTimeout(resolve, 2000));
        await withApp({ healthCheck: slow, healthDatabase: "json", healthTimeoutMs: 20 }, async (url) => {
            const res = await fetch(`${url}/health`);
            assert.equal(res.status, 503);
            const text = await res.text();
            assert.deepEqual(JSON.parse(text), { status: "error", database: "json" });
            assert.ok(!text.toLowerCase().includes("timed out"));
        });
    } finally {
        console.error = original;
    }
});

test("GET /health keeps its result: 100 requests in the same period run the check once; after the period it runs again", async () => {
    let clock = 1_000_000;
    let calls = 0;
    await withApp({ healthCheck: async () => { calls += 1; }, now: () => new Date(clock), rateLimits: { ...HIGH_LIMITS, healthCacheSeconds: 5 } }, async (url) => {
        const responses = await Promise.all(Array.from({ length: 100 }, () => fetch(`${url}/health`)));
        assert.ok(responses.every((res) => res.status === 200));
        assert.equal(calls, 1);
        clock += 4_999;
        assert.equal((await fetch(`${url}/health`)).status, 200);
        assert.equal(calls, 1);
        clock += 2; // 5 s since the check finished
        assert.equal((await fetch(`${url}/health`)).status, 200);
        assert.equal(calls, 2);
    });
});

test("GET /health also keeps a failed result for the period, without logging it again", async () => {
    let clock = 1_000_000;
    let calls = 0;
    let logged = 0;
    const original = console.error;
    console.error = () => { logged += 1; };
    try {
        await withApp({ healthCheck: async () => { calls += 1; throw new Error("down"); }, now: () => new Date(clock), rateLimits: HIGH_LIMITS }, async (url) => {
            for (let i = 0; i < 5; i++) assert.equal((await fetch(`${url}/health`)).status, 503);
            assert.equal(calls, 1);
            assert.equal(logged, 1);
            clock += 5_001;
            assert.equal((await fetch(`${url}/health`)).status, 503);
            assert.equal(calls, 2);
        });
    } finally {
        console.error = original;
    }
});

test("GET /health: requests that arrive while a check is running share it", async () => {
    let calls = 0;
    const slow = () => { calls += 1; return new Promise((resolve) => setTimeout(resolve, 50)); };
    await withApp({ healthCheck: slow, rateLimits: HIGH_LIMITS }, async (url) => {
        const responses = await Promise.all(Array.from({ length: 20 }, () => fetch(`${url}/health`)));
        assert.ok(responses.every((res) => res.status === 200));
        assert.equal(calls, 1);
    });
});

test("GET /health says which rate limit store answered last: memory by default, redis when the store says so", async () => {
    await withApp({ healthCheck: async () => {}, rateLimits: HIGH_LIMITS }, async (url) => {
        assert.equal((await (await fetch(`${url}/health`)).json()).rateLimit, "memory");
    });
    const store = { mode: () => "redis", hit: async (name, limit) => ({ allowed: true, limit, remaining: limit - 1, resetSeconds: 1 }) };
    await withApp({ healthCheck: async () => {}, rateLimitStore: store, rateLimits: HIGH_LIMITS }, async (url) => {
        assert.equal((await (await fetch(`${url}/health`)).json()).rateLimit, "redis");
    });
});

// ---- GET /api/v1/search ----
const search = async (query) => {
    const res = await fetch(`${base}/api/v1/search?${query}`);
    return { status: res.status, json: await res.json() };
};

test("GET /api/v1/search finds in several types at once, grouped, with url and the field that matched", async () => {
    const { status, json } = await search("q=pirate");
    assert.equal(status, 200);
    assert.equal(json.query, "pirate");
    assert.equal(json.fuzzy, false);
    assert.deepEqual(Object.keys(json.results), ["characters", "devilFruits", "organizations", "arcs", "chapters", "volumes"]);
    assert.deepEqual(json.results.characters.items, [{ type: "characters", id: "roronoa-zoro", Name: "Roronoa Zoro", match: "Epithet", url: "/api/v1/characters/roronoa-zoro" }]);
    assert.equal(json.results.organizations.total, 2);
    assert.deepEqual(json.results.organizations.items.map((o) => o.id), ["sun-pirates", "straw-hat-pirates"]); // shorter name first
    assert.equal(json.results.organizations.items[0].url, "/api/v1/organizations/sun-pirates");
    assert.deepEqual(json.results.devilFruits, { total: 0, items: [] });
});

test("GET /api/v1/search ?types filters the types searched (repeated ones ignored) and ?limit cuts each list keeping the total", async () => {
    const only = await search("q=arc&types=arcs,volumes,arcs");
    assert.deepEqual(Object.keys(only.json.results), ["arcs", "volumes"]);

    const limited = await search("q=arc&types=arcs&limit=2");
    assert.equal(limited.json.results.arcs.total, 3);
    assert.deepEqual(limited.json.results.arcs.items.map((a) => a.id), ["first", "third"]); // same rank and length: alphabetical
    assert.equal(limited.json.results.arcs.items[0].Name, "First Arc");
    assert.equal(limited.json.results.arcs.items[0].match, "Arc");
});

test("GET /api/v1/search matches aliases, accents, punctuation, volumes and chapters", async () => {
    const alias = (await search("q=sogeking&types=characters")).json.results.characters.items;
    assert.deepEqual(alias.map((c) => [c.id, c.match]), [["usopp", "Alias"]]);

    const punctuation = (await search("q=monkey%20d%20luffy&types=characters")).json.results.characters.items;
    assert.equal(punctuation[0].id, "monkey-d-luffy");
    const accents = (await search("q=L%C5%ABffy&types=characters")).json.results.characters.items;
    assert.equal(accents[0].id, "monkey-d-luffy");

    const volume = (await search("q=us%203&types=volumes")).json.results.volumes.items;
    assert.deepEqual(volume, [{ type: "volumes", id: 3, Name: "US 3", match: "US.Title", url: "/api/v1/volumes/3" }]);
    const chapter = (await search("q=chapter%2025&types=chapters")).json.results.chapters.items;
    assert.equal(chapter[0].url, "/api/v1/chapters/id-25");
});

test("GET /api/v1/search delivers the reduced Image of fruits and organizations, and omits it when there is none", async () => {
    const fruits = (await search("q=no%20mi&types=devil-fruits&limit=20")).json.results.devilFruits.items;
    const gomu = fruits.find((f) => f.id === "gomu-gomu-no-mi");
    assert.equal(gomu.Image, "https://res.cloudinary.com/demo/image/upload/c_limit,w_600,q_auto,f_auto/v1/devil-fruits/gomu-gomu-no-mi.png");
    assert.equal("Image" in fruits.find((f) => f.id === "mera-mera-no-mi"), false);
    const orgs = (await search("q=cross&types=organizations")).json.results.organizations.items;
    assert.equal(orgs[0].Image, "https://static.wikia.nocookie.net/onepiece/images/cross-guild.png");
    assert.equal("Image" in (await search("q=lufy&types=characters")).json.results.characters.items[0], false);
});

test("GET /api/v1/search tolerates typos only when nothing matches, and says so with fuzzy: true", async () => {
    const typo = await search("q=lufy");
    assert.equal(typo.json.fuzzy, true);
    assert.equal(typo.json.results.characters.items[0].id, "monkey-d-luffy");

    const exact = await search("q=zoro");
    assert.equal(exact.json.fuzzy, false);
    assert.deepEqual(exact.json.results.characters.items.map((c) => c.id), ["roronoa-zoro"]);
});

test("GET /api/v1/search without results is 200 with empty lists", async () => {
    const { status, json } = await search("q=qqqqqqqq");
    assert.equal(status, 200);
    for (const list of Object.values(json.results)) assert.deepEqual(list, { total: 0, items: [] });
});

test("GET /api/v1/search validates q, types and limit (400)", async () => {
    for (const query of ["", "q=a", "q=%3F%3F%21", "q=%20a%20", "q=luffy&types=ships", "q=luffy&types=", "q=luffy&limit=21", "q=luffy&limit=0", `q=${"a".repeat(101)}`]) {
        const { status, json } = await search(query);
        assert.equal(status, 400, query);
        assert.equal(typeof json.error, "string");
    }
    assert.equal((await search("q=%3F%3F%21")).json.error, "q must contain at least 2 letters or numbers");
});

test("search service ranks exact > starts with > word > contains, accents included, and survives volumes without titles", async () => {
    const { createSearchService } = await import("../src/services/search.service.js");
    const none = { findAll: async () => [] };
    const service = createSearchService({
        charactersRepository: { findAll: async () => [
            { id: "palace", Name: "Palace" },
            { id: "portgas-d-ace", Name: "Portgas D. Ace" },
            { id: "ace-of-spades", Name: "Ace of Spades" },
            { id: "ace", Name: "Ace" },
            { id: "oka", Name: "Oka", Epithet: "Ōka Shichibukai" },
        ] },
        devilFruitsRepository: none,
        organizationsRepository: none,
        arcsRepository: none,
        chaptersRepository: none,
        volumesRepository: { findAll: async () => [{ Volume: 1, Japan: null, US: null }, { Volume: 2, Japan: { Title: null }, US: { Title: null } }, { Volume: 3, Japan: { Title: "Romance Dawn" }, US: null }] },
    });
    const ace = await service.search({ q: "ace", types: ["characters"], limit: 5 });
    assert.deepEqual(ace.results.characters.items.map((c) => c.id), ["ace", "ace-of-spades", "portgas-d-ace", "palace"]);

    const accents = await service.search({ q: "oka shichibukai", types: ["characters"], limit: 5 });
    assert.deepEqual(accents.results.characters.items.map((c) => [c.id, c.match]), [["oka", "Epithet"]]);

    const volumes = await service.search({ q: "romance", types: ["volumes"], limit: 5 });
    assert.deepEqual(volumes.results.volumes.items, [{ type: "volumes", id: 3, Name: "Romance Dawn", match: "Japan.Title", url: "/api/v1/volumes/3" }]);
});

test("search service breaks ties by the priority of the matched field before the length of Name", async () => {
    const { createSearchService } = await import("../src/services/search.service.js");
    const none = { findAll: async () => [] };
    const build = (characters) => createSearchService({
        charactersRepository: { findAll: async () => characters },
        devilFruitsRepository: none,
        organizationsRepository: none,
        arcsRepository: none,
        chaptersRepository: none,
        volumesRepository: none,
    });

    // fuzzy: Sabo (alias Lucy) and Luffy are both at distance 1, but Luffy matches on its main field
    const fuzzy = await build([
        { id: "sabo", Name: "Sabo", Alias: ["Lucy"] },
        { id: "monkey-d-luffy", Name: "Monkey D. Luffy" },
    ]).search({ q: "lufy", types: ["characters"], limit: 5 });
    assert.equal(fuzzy.fuzzy, true);
    assert.deepEqual(fuzzy.results.characters.items.map((c) => [c.id, c.match]), [["monkey-d-luffy", "Name"], ["sabo", "Alias"]]);

    // normal: an exact alias and an exact name tie on score, Name goes first even with a longer Name
    const normal = await build([
        { id: "kid", Name: "Kid", Alias: ["Captain"] },
        { id: "captain", Name: "Captain" },
    ]).search({ q: "captain", types: ["characters"], limit: 5 });
    assert.equal(normal.fuzzy, false);
    assert.deepEqual(normal.results.characters.items.map((c) => [c.id, c.match]), [["captain", "Name"], ["kid", "Alias"]]);

    // same score in several fields: match is the one with the highest priority
    const both = await build([{ id: "x", Name: "Zeta", Epithet: "Zeta" }]).search({ q: "zeta", types: ["characters"], limit: 5 });
    assert.equal(both.results.characters.items[0].match, "Name");
});

// ---- API keys in /api/v1 ----

const INVALID = { error: "Invalid API key" };

test("GET without a key is 200 and with a valid user key is 200", async () => {
    assert.equal((await fetch(`${base}/api/v1/chapters`)).status, 200);
    assert.equal((await fetch(`${base}/api/v1/chapters`, { headers: { "x-api-key": USER_KEY } })).status, 200);
    assert.equal((await fetch(`${base}/api/v1/arcs`, { headers: { "x-api-key": ADMIN_KEY } })).status, 200);
});

test("a malformed, unknown or revoked key is 401 with the same message (never anonymous), and the answer is not cached", async () => {
    const { key: revoked, keyId, user } = await createTestApiKey(memoryAuth, PEPPER, { githubId: 20 });
    const unknown = `op_live_${"B".repeat(43)}`;
    assert.equal((await fetch(`${base}/api/v1/chapters`, { headers: { "x-api-key": revoked } })).status, 200);
    assert.equal(await memoryAuth.apiKeysRepository.revoke(keyId, user.id), true);

    for (const key of ["wrong", "", unknown, revoked, `${USER_KEY}x`]) {
        const res = await fetch(`${base}/api/v1/chapters`, { headers: { "x-api-key": key } });
        assert.equal(res.status, 401, key);
        assert.deepEqual(await res.json(), INVALID, key);
        assert.equal(res.headers.get("cache-control"), "no-store");
    }
});

test("a key in the URL is 400, even a valid one", async () => {
    for (const name of ["api_key", "apiKey"]) {
        for (const headers of [{}, { "x-api-key": USER_KEY }]) {
            const res = await fetch(`${base}/api/v1/chapters?${name}=${USER_KEY}`, { headers });
            assert.equal(res.status, 400, name);
            assert.deepEqual(await res.json(), { error: "Send the API key in the x-api-key header, not in the URL" });
        }
    }
});

test("POST: no key 401 'API key required', user key 403 'Admin API key required', admin key 201", async () => {
    const none = await post(form(valid(400)), {});
    assert.equal(none.status, 401);
    assert.deepEqual(await none.json(), { error: "API key required" });
    const user = await post(form(valid(400)), { "x-api-key": USER_KEY });
    assert.equal(user.status, 403);
    assert.deepEqual(await user.json(), { error: "Admin API key required" });
    assert.equal((await post(form(valid(400)))).status, 201);
});

test("an admin removed from ADMIN_GITHUB_IDS (syncRoles) gets 403 with the key they already had", async () => {
    const { key } = await createTestApiKey(memoryAuth, PEPPER, { githubId: 30, role: "admin" });
    assert.equal((await post(form({}), { "x-api-key": key })).status, 400); // admin: reached the validation
    assert.equal(await memoryAuth.usersRepository.syncRoles([1]), 1); // 1 stays admin, 30 is demoted
    assert.equal((await post(form(valid(401)), { "x-api-key": key })).status, 403);
    assert.equal((await post(form(valid(401)))).status, 201); // the admin that stayed is not affected
});

test("last_used_at is set on the first use and not again on an immediate second request; it is refreshed after 5 minutes", async () => {
    let clock = Date.parse("2026-12-11T12:00:00Z");
    const settle = () => new Promise((resolve) => setTimeout(resolve, 20)); // the update is not awaited by the request
    const { key, keyId } = await createTestApiKey(memoryAuth, PEPPER, { githubId: 40 });
    const lastUsed = () => memoryAuth.apiKeys.get(keyId).lastUsedAt;
    await withApp({ now: () => new Date(clock) }, async (url) => {
        assert.equal(lastUsed(), null);
        assert.equal((await fetch(`${url}/api/v1/arcs`, { headers: { "x-api-key": key } })).status, 200);
        await settle();
        assert.equal(lastUsed().getTime(), clock);

        clock += 60 * 1000;
        assert.equal((await fetch(`${url}/api/v1/arcs`, { headers: { "x-api-key": key } })).status, 200);
        await settle();
        assert.equal(lastUsed().getTime(), clock - 60 * 1000); // not touched again

        clock += 6 * 60 * 1000;
        assert.equal((await fetch(`${url}/api/v1/arcs`, { headers: { "x-api-key": key } })).status, 200);
        await settle();
        assert.equal(lastUsed().getTime(), clock);
    });
});

test("a failing last_used_at update does not fail the request and logs only a fixed message", async () => {
    const { key } = await createTestApiKey(memoryAuth, PEPPER, { githubId: 41 });
    const failing = { ...memoryAuth.apiKeysRepository, touchLastUsed: async () => { throw new Error("db password leaked here"); } };
    const warnings = [];
    const original = console.warn;
    console.warn = (...args) => warnings.push(args.join(" "));
    try {
        await withApp({ apiKeysRepository: failing }, async (url) => {
            assert.equal((await fetch(`${url}/api/v1/arcs`, { headers: { "x-api-key": key } })).status, 200);
            await new Promise((resolve) => setTimeout(resolve, 20));
        });
    } finally {
        console.warn = original;
    }
    assert.deepEqual(warnings, ["Could not update the last use of an API key"]);
});

test("CORS preflight accepts the x-api-key header from browsers", async () => {
    const res = await fetch(`${base}/api/v1/chapters`, {
        method: "OPTIONS",
        headers: { Origin: "https://example.com", "Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": "x-api-key" },
    });
    assert.equal(res.status, 204);
    assert.equal(res.headers.get("access-control-allow-origin"), "*");
    assert.match(res.headers.get("access-control-allow-headers") ?? "", /x-api-key/i);
});
