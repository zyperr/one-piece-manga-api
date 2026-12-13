import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import { validate as validateOpenApi } from "@readme/openapi-parser";
import { createApp } from "../src/app.js";
import { buildOpenApiDocument } from "../src/docs/openapi.js";
import { joiToParameters, joiToRequestBody } from "../src/docs/joiToOpenApi.js";
import { buildAuthConfig } from "../src/config/env.js";
import { sha256Hex } from "../src/utils/authCrypto.js";
import { isWellFormedApiKey } from "../src/utils/apiKeys.js";
import { createJsonStore } from "../src/repositories/jsonStore.js";
import { createChaptersRepository } from "../src/repositories/chapters.repository.js";
import { createVolumesRepository } from "../src/repositories/volumes.repository.js";
import { createArcsRepository } from "../src/repositories/arcs.repository.js";
import { createCharactersRepository } from "../src/repositories/characters.repository.js";
import { createDevilFruitsRepository } from "../src/repositories/devilFruits.repository.js";
import { createOrganizationsRepository } from "../src/repositories/organizations.repository.js";
import { listQuerySchema, chapterBodySchema } from "../src/schemas/chapters.schema.js";
import { characterListQuerySchema } from "../src/schemas/characters.schema.js";
import { volumeParamsSchema } from "../src/schemas/volumes.schema.js";
import { searchQuerySchema } from "../src/schemas/search.schema.js";
import { keyBodySchema } from "../src/schemas/account.schema.js";
import { createMemoryAuthRepositories } from "./helpers/memoryAuthRepositories.js";
import { HIGH_LIMITS } from "./helpers/rateLimits.js";

// ---------- T1: Joi schema -> OpenAPI ----------

const parameter = (parameters, name) => parameters.find((item) => item.name === name);

test("joiToParameters: perPage keeps minimum 1, maximum 10 and default 10 of the real Joi schema", () => {
    const perPage = parameter(joiToParameters(listQuerySchema, "query"), "perPage");
    assert.equal(perPage.in, "query");
    assert.equal(perPage.required, false);
    assert.deepEqual(perPage.schema, { type: "integer", default: 10, minimum: 1, maximum: 10 });
});

test("joiToParameters: sort of the characters and fruitType keep their enum (and say they ignore case)", () => {
    const parameters = joiToParameters(characterListQuerySchema, "query");
    assert.deepEqual(parameter(parameters, "sort").schema.enum, ["name", "bounty"]);
    assert.equal(parameter(parameters, "sort").schema.default, "name");
    const fruitType = parameter(parameters, "fruitType");
    assert.deepEqual(fruitType.schema.enum, ["Paramecia", "Zoan", "Logia", "Unknown"]);
    assert.match(fruitType.description, /Case-insensitive/);
    assert.equal(parameter(parameters, "minBounty").schema.minimum, 0);
    assert.equal(parameter(parameters, "devilFruit").schema.type, "boolean");
});

test("joiToParameters: a path parameter is always required; a query one only when Joi says so", () => {
    const [number] = joiToParameters(volumeParamsSchema, "path");
    assert.deepEqual(number, { name: "number", in: "path", required: true, schema: { type: "integer", minimum: 1 } });
    const search = joiToParameters(searchQuerySchema, "query");
    assert.equal(parameter(search, "q").required, true);
    assert.equal(parameter(search, "limit").required, false);
    assert.deepEqual(parameter(search, "q").schema, { type: "string", minLength: 2, maxLength: 100 });
});

test("joiToParameters: patterns, rules between keys and the texts given by the caller end up in the description", () => {
    const parameters = joiToParameters(listQuerySchema, "query", { descriptions: { arc: "Id of an arc." } });
    assert.equal(parameter(parameters, "volume").schema.pattern, "^[Vv]olume_\\d+$");
    assert.match(parameter(parameters, "volume").description, /Cannot be combined with `arc`/);
    assert.match(parameter(parameters, "arc").description, /^Id of an arc\. Cannot be combined with `volume`/);
    // oxor is not left in the schema of the parameter
    assert.equal(parameter(parameters, "arc").schema.oneOf, undefined);
});

test("joiToParameters: a wrong location is a programming error", () => {
    assert.throws(() => joiToParameters(listQuerySchema, "header"), /location/);
});

test("joiToRequestBody: POST /api/v1/chapters is multipart/form-data with Cover as a binary file", () => {
    const { required, content } = joiToRequestBody(chapterBodySchema, "multipart/form-data", {
        files: { Cover: { description: "Cover image.", contentType: "image/png" } },
    });
    assert.equal(required, true);
    const { schema, encoding } = content["multipart/form-data"];
    assert.deepEqual(schema.properties.Cover, { type: "string", format: "binary", description: "Cover image." });
    assert.deepEqual(encoding, { Cover: { contentType: "image/png" } });
    assert.ok(!schema.required.includes("Cover")); // optional: the volume's cover is reused
    assert.deepEqual(schema.required, ["Text", "Chapter", "Volume", "CoverCharacters", "TotalPagesPerVolume", "VolumeTitle"]);
    assert.equal(schema.properties.Chapter.minimum, 1);
    // the inverted pattern ("must not look like a JSON array") is not turned into "must match ^\["
    assert.equal(schema.properties.CoverCharacters.items.pattern, undefined);
    assert.equal(schema.additionalProperties, undefined); // unknown fields are dropped, not rejected
});

test("joiToRequestBody: a JSON body from a Joi schema", () => {
    const { content } = joiToRequestBody(keyBodySchema, "application/json", { descriptions: { name: "A name." } });
    assert.deepEqual(content["application/json"].schema, {
        type: "object",
        properties: { name: { type: "string", minLength: 1, maxLength: 50, description: "A name." } },
        required: ["name"],
    });
});

// ---------- the app of the next tests ----------

const PEPPER = "test-pepper-for-the-openapi-tests-0123456789";
const APP_ORIGIN = "http://localhost:8080";
const authConfig = buildAuthConfig({
    GITHUB_CLIENT_ID: "test-client-id",
    GITHUB_CLIENT_SECRET: "test-client-secret-value",
    GITHUB_CALLBACK_URL: `${APP_ORIGIN}/auth/github/callback`,
    APP_ORIGIN,
    API_KEY_PEPPER: PEPPER,
});
const memoryAuth = createMemoryAuthRepositories();
const fakeGithubClient = { authorizeUrl: () => "https://github.example/authorize" };

const cloudinary = (folder, file) => `https://res.cloudinary.com/demo/image/upload/v1/${folder}/${file}.png`;
const chapter = (n, extra = {}) => ({ id: `id-${n}`, Text: `Chapter ${n}`, Chapter: n, Volume: n <= 2 ? 1 : 2, CoverCharacters: ["Luffy"], TotalPagesPerVolume: 200, VolumeTitle: "Title", ...extra });
const edition = (title) => ({ Title: title, ReleaseDate: "1997-12-24", Pages: 208, Isbn: "978-4-08-872509-3" });
const arc = (id, Arc, ChapterStart, ChapterEnd) => ({ id, Arc, Saga: "East Blue", ChapterStart, ChapterEnd, VolumeStart: 1, VolumeEnd: 2, EpisodeStart: 1, EpisodeEnd: 4, EpisodeNotes: null, Summary: "Summary", KeyPlotPoints: null });
const character = (id, Name, extra = {}) => ({ id, Name, JapaneseName: null, RomanizedName: null, Epithet: null, Alias: [], HasBounty: true, Bounty: 100, BountyAtLeast: false, BountyStars: null, Status: "Alive", Age: 19, Birthday: "May 5th", HeightCm: 174, Origin: "East Blue", Affiliations: ["Straw Hat Pirates"], Occupations: ["Pirate"], DebutChapter: 1, DebutEpisode: 1, ...extra });
const member = (CharacterId, Current = true) => ({ CharacterId, Current, Note: null });

const data = {
    // chapter 1 has every optional field and a Cloudinary cover (CoverOriginal); chapter 3 has none of them
    Chapters: [
        chapter(1, { Cover: cloudinary("volumes", "volume-1"), ShortSummary: "A summary.", CoverPageInfo: "Info", coverChapter: "1", TextJapanese: "JP", TextRomaji: "Romaji" }),
        chapter(2, { Cover: "https://img.example/volume-1.png" }),
        chapter(3),
    ],
    Volumes: [
        { Volume: 1, Japan: edition("JP 1"), US: { ...edition("US 1"), ReleaseDate: null, Pages: null, Isbn: null }, CoverCharacters: ["Luffy"], Chapters: [1, 2] },
        { Volume: 2, Japan: edition("JP 2"), US: edition("US 2"), CoverCharacters: [], Chapters: [3] },
    ],
    Arcs: [arc("romance-dawn", "Romance Dawn Arc", 1, 2), arc("orange-town", "Orange Town Arc", 3, null)],
    Characters: [
        character("monkey-d-luffy", "Monkey D. Luffy", { Epithet: "Straw Hat", Alias: ["Luffy"], Bounty: 3000000000 }),
        character("rob-lucci", "Rob Lucci", { HasBounty: false, Bounty: null, Age: null, HeightCm: null, DebutChapter: 3 }),
    ],
    DevilFruits: [
        {
            id: "gomu-gomu-no-mi", Name: "Gomu Gomu no Mi", JapaneseName: "JP", EnglishName: "Gum-Gum Fruit", Meaning: "Rubber", Type: "Paramecia", SubType: null, DebutChapter: 1, DebutEpisode: 4, FruitDebutChapter: null,
            Image: cloudinary("devil-fruits", "gomu-gomu-no-mi"),
            Forms: [{ Name: "Gear Fifth", Image: cloudinary("devil-fruits", "gear-fifth") }, { Name: "No image", Image: null }],
            Users: [{ Name: "Monkey D. Luffy", CharacterId: "monkey-d-luffy", Current: true, Note: null }],
        },
        { id: "mystery-fruit", Name: "Mystery Fruit", JapaneseName: null, EnglishName: null, Meaning: null, Type: null, SubType: null, DebutChapter: 3, DebutEpisode: null, FruitDebutChapter: null, Forms: [], Users: [] },
    ],
    Organizations: [
        {
            id: "straw-hat-pirates", Name: "Straw Hat Pirates", Kind: "crew", JapaneseName: "JP", RomanizedName: null, EnglishName: null, DebutChapter: 1, DebutEpisode: 1, Status: "Active",
            Occupation: "Pirates", Residency: null, TotalBounty: 3000000000, TotalBountyAtLeast: true,
            Image: cloudinary("organizations", "straw-hat-pirates"),
            OtherImages: [{ Caption: "Former Jolly Roger", Image: cloudinary("organizations", "former") }],
            Ships: ["Going Merry"], Leaders: [{ Name: "Monkey D. Luffy", CharacterId: "monkey-d-luffy", Role: "Captain", Current: true }],
            Affiliations: [{ Name: "Cross Guild", OrganizationId: null, Current: false }],
            Members: [member("monkey-d-luffy")],
        },
        { id: "cross-guild", Name: "Cross Guild", Kind: "organization", JapaneseName: null, RomanizedName: null, EnglishName: null, DebutChapter: 3, DebutEpisode: null, Status: null, Occupation: null, Residency: null, TotalBounty: null, TotalBountyAtLeast: false, OtherImages: [], Ships: [], Leaders: [], Affiliations: [], Members: [member("rob-lucci", false)] },
    ],
};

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

let app, server, base, dataFile, sessionCookie;
const servers = [];

// A throwaway app on a random port (closed in `after`)
async function listen(overrides = {}) {
    const instance = createApp({
        rateLimits: HIGH_LIMITS,
        ...repositories(dataFile),
        imageService: {},
        authConfig,
        usersRepository: memoryAuth.usersRepository,
        sessionsRepository: memoryAuth.sessionsRepository,
        apiKeysRepository: memoryAuth.apiKeysRepository,
        githubClient: fakeGithubClient,
        ...overrides,
    });
    const srv = await new Promise((resolve) => { const s = instance.listen(0, () => resolve(s)); });
    servers.push(srv);
    return { app: instance, server: srv, base: `http://localhost:${srv.address().port}` };
}

before(async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "op-openapi-"));
    dataFile = path.join(dir, "data.json");
    await writeFile(dataFile, JSON.stringify(data));
    ({ app, server, base } = await listen());
    // a logged-in person straight in the repositories
    const user = await memoryAuth.usersRepository.upsertFromGithub({ githubId: 77, login: "openapi-user", avatarUrl: "https://avatars.githubusercontent.com/u/77", role: "user" });
    const sessionId = "session-for-the-openapi-tests-0123456789";
    await memoryAuth.sessionsRepository.create({ idHash: sha256Hex(sessionId), userId: user.id, expiresAt: new Date(Date.now() + 3_600_000) });
    sessionCookie = `op_session=${sessionId}`;
});
after(() => { for (const srv of servers) srv.close(); });

const getJson = async (url, init) => {
    const res = await fetch(`${base}${url}`, init);
    return { res, json: await res.json() };
};

// ---------- T2: the document ----------

const doc = buildOpenApiDocument();
const METHODS = ["get", "put", "post", "delete", "options", "head", "patch", "trace"];
const documentedOperations = (document) => Object.entries(document.paths).flatMap(([route, item]) => METHODS.filter((method) => item[method]).map((method) => `${method.toUpperCase()} ${route}`));

test("the document is a valid OpenAPI 3.1 document (@readme/openapi-parser)", async () => {
    // validate() resolves the $refs in place: it gets a copy. It answers { valid, errors, warnings } and does not throw
    const result = await validateOpenApi(structuredClone(doc));
    assert.equal(result.valid, true, JSON.stringify(result.errors?.map((error) => error.message.split("\n")[0])));
    assert.deepEqual(result.warnings, []);
    assert.equal(doc.openapi, "3.1.0");
    assert.equal(doc.info.version, "v1");
    assert.match(doc.info.description, /One Piece Wiki/);
    // the validator does reject a broken document (a $ref to nowhere)
    const broken = structuredClone(doc);
    broken.paths["/health"].get.responses[200].content["application/json"].schema.$ref = "#/components/schemas/Nope";
    assert.equal((await validateOpenApi(broken)).valid, false);
});

test("info, relative server, tags of every operation and the two security schemes", () => {
    assert.deepEqual(doc.servers, [{ url: "/" }]);
    assert.equal(buildOpenApiDocument({ version: "v2", serverUrl: "https://api.example" }).info.version, "v2");
    assert.deepEqual(buildOpenApiDocument({ serverUrl: "https://api.example" }).servers, [{ url: "https://api.example" }]);
    const tags = new Set(doc.tags.map((tag) => tag.name));
    for (const name of ["Chapters", "Volumes", "Arcs", "Characters", "Devil Fruits", "Organizations", "Search", "Health", "Auth", "Account"]) assert.ok(tags.has(name), name);
    for (const item of Object.values(doc.paths)) {
        for (const method of METHODS.filter((name) => item[name])) assert.ok(item[method].tags.every((tag) => tags.has(tag)), item[method].operationId);
    }
    const { description: keyText, ...apiKeyAuth } = doc.components.securitySchemes.ApiKeyAuth;
    const { description: cookieText, ...cookieScheme } = doc.components.securitySchemes.SessionCookie;
    assert.deepEqual(apiKeyAuth, { type: "apiKey", in: "header", name: "x-api-key" });
    assert.deepEqual(cookieScheme, { type: "apiKey", in: "cookie", name: "op_session" });
    assert.ok(keyText && cookieText);
});

test("every operation has a unique operationId and a 429 with Retry-After and the RateLimit-* headers", () => {
    const ids = [];
    for (const [route, item] of Object.entries(doc.paths)) {
        for (const method of METHODS.filter((name) => item[name])) {
            const operation = item[method];
            ids.push(operation.operationId);
            assert.ok(operation.responses[429], `${method} ${route} has no 429`);
            const success = Object.entries(operation.responses).find(([status]) => /^[23]/.test(status))[1];
            assert.deepEqual(Object.keys(success.headers).filter((name) => name.startsWith("RateLimit-")), ["RateLimit-Limit", "RateLimit-Remaining", "RateLimit-Reset"], `${method} ${route}`);
        }
    }
    assert.equal(new Set(ids).size, ids.length);
    const tooMany = doc.components.responses.TooManyRequests;
    assert.ok(tooMany.headers["Retry-After"] && tooMany.headers["RateLimit-Limit"]);
});

test("security: GETs of /api/v1 are anonymous or with a key, creating a chapter needs an API key, /account and /auth/me need the session", () => {
    const anonymousOrKey = [{}, { ApiKeyAuth: [] }];
    for (const operation of documentedOperations(doc).filter((name) => name.startsWith("GET /api/v1"))) {
        const [method, route] = operation.split(" ");
        assert.deepEqual(doc.paths[route][method.toLowerCase()].security, anonymousOrKey, operation);
    }
    assert.deepEqual(doc.paths["/api/v1/chapters"].post.security, [{ ApiKeyAuth: [] }]);
    for (const [route, method] of [["/auth/me", "get"], ["/account", "delete"], ["/account/keys", "get"], ["/account/keys", "post"], ["/account/keys/{id}", "delete"]]) {
        assert.deepEqual(doc.paths[route][method].security, [{ SessionCookie: [] }], `${method} ${route}`);
        assert.match(doc.paths[route][method].description, /session cookie/);
    }
    assert.equal(doc.paths["/health"].get.security, undefined);
});

test("the document holds no credential: no well-formed API key, no token", () => {
    const text = JSON.stringify(doc);
    assert.deepEqual(text.match(/op_live_[A-Za-z0-9_-]+/g)?.filter(isWellFormedApiKey) ?? [], []);
    assert.ok(!/gh[opsu]_[A-Za-z0-9]{20,}/.test(text));
});

// "/api/v1/chapters/:id" (Express) -> "/api/v1/chapters/{id}" (OpenAPI)
const toOpenApiPath = (route) => route.replace(/:([A-Za-z0-9_]+)/g, "{$1}");
const joinPaths = (prefix, route) => {
    const joined = `${prefix}${route === "/" ? "" : route}`.replace(/\/+$/, "");
    return joined === "" ? "/" : joined;
};
// where a router is mounted, from the regular expression that Express keeps in the layer
const mountPath = (layer) => (layer.regexp.fast_slash ? "" : layer.regexp.source.replace("^", "").replace("\\/?(?=\\/|$)", "").replaceAll("\\/", "/"));

// Every route that the real Express app has, as "GET /api/v1/chapters/{id}": walks the routers (middlewares are not routes)
function registeredOperations(expressApp) {
    const found = [];
    const walk = (stack, prefix) => {
        for (const layer of stack) {
            if (layer.route) {
                assert.equal(typeof layer.route.path, "string", "routes must have a string path");
                for (const method of Object.keys(layer.route.methods)) found.push(`${method.toUpperCase()} ${toOpenApiPath(joinPaths(prefix, layer.route.path))}`);
            } else if (layer.name === "router") {
                walk(layer.handle.stack, `${prefix}${mountPath(layer)}`);
            }
        }
    };
    walk(expressApp._router.stack, "");
    return found;
}

// Routes that exist in Express on purpose without OpenAPI documentation. Add one only with the reason.
const UNDOCUMENTED_ROUTES = new Set([
    // temporary TRUST_PROXY diagnostic (admin only, off unless DEBUG_IP=1): it goes away once the proxy count is measured
    "GET /debug/ip",
    // the icon that browsers ask for by themselves: a static file, not part of the API
    "GET /favicon.svg",
    "GET /favicon.ico",
]);

test("coverage: every route of the Express app is documented and every documented operation exists in Express", () => {
    const registered = new Set(registeredOperations(app).filter((name) => !UNDOCUMENTED_ROUTES.has(name)));
    const documented = new Set(documentedOperations(doc));
    assert.ok(registered.size >= 25, `the walk found only ${registered.size} routes`); // it cannot pass by finding nothing
    assert.deepEqual([...registered].filter((name) => !documented.has(name)).sort(), [], "registered in Express but not documented (add them to src/docs/openapi.js)");
    assert.deepEqual([...documented].filter((name) => !registered.has(name)).sort(), [], "documented but not registered in Express");
});

test("coverage: the path parameters of each operation are the ones of its path", () => {
    for (const [route, item] of Object.entries(doc.paths)) {
        const inPath = [...route.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
        for (const method of METHODS.filter((name) => item[name])) {
            const declared = (item[method].parameters ?? []).filter((param) => param.in === "path").map((param) => param.name).sort();
            assert.deepEqual(declared, inPath, `${method} ${route}`);
        }
    }
});

test("GET /openapi.json answers the document with open CORS and the public cache of /api/v1", async () => {
    const { res, json } = await getJson("/openapi.json");
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type"), /^application\/json/);
    assert.equal(res.headers.get("access-control-allow-origin"), "*");
    assert.equal(res.headers.get("cache-control"), "public, max-age=300, stale-while-revalidate=86400");
    assert.ok(res.headers.get("etag"));
    assert.deepEqual(json, JSON.parse(JSON.stringify(doc))); // as JSON: the undefined of the objects is not sent
    // CORS preflight, like /api/v1
    const preflight = await fetch(`${base}/openapi.json`, { method: "OPTIONS", headers: { origin: "https://other.example", "access-control-request-method": "GET" } });
    assert.equal(preflight.headers.get("access-control-allow-origin"), "*");
    // the same document every time (it is built at startup, not per request)
    assert.deepEqual((await getJson("/openapi.json")).json, json);
});

test("GET /openapi.json uses CACHE_MAX_AGE (cacheMaxAge) of the app", async () => {
    const other = await listen({ cacheMaxAge: 60 });
    const res = await fetch(`${other.base}/openapi.json`);
    assert.equal(res.headers.get("cache-control"), "public, max-age=60, stale-while-revalidate=86400");
});

// ---------- T3: real responses against components.schemas ----------

// strict: an unknown keyword or format in a schema is an error, not silently ignored. `examples` is standard; formats are the ones the schemas use.
const ajv = new Ajv2020({ strict: true, allowUnionTypes: true });
ajv.addFormat("date-time", /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/);
ajv.addFormat("uuid", /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
const definitions = JSON.parse(JSON.stringify(doc.components.schemas).replaceAll("#/components/schemas/", "#/$defs/"));
const validators = new Map();
const validatorFor = (name) => {
    assert.ok(definitions[name], `components.schemas.${name} does not exist`);
    if (!validators.has(name)) validators.set(name, ajv.compile({ $defs: definitions, $ref: `#/$defs/${name}` }));
    return validators.get(name);
};
// Only the paths and messages of the errors are shown, never the data (it could hold a key)
function assertFits(name, body, label = name) {
    const check = validatorFor(name);
    assert.ok(check(body), `${label} does not fit ${name}: ${ajv.errorsText(check.errors)}`);
}

// [path, schema] of the real answers of the app (the data file of this test has every optional field somewhere)
const FITS = [
    ["/api/v1/chapters", "ChapterList"],
    ["/api/v1/chapters?volume=Volume_1", "ChapterList"],
    ["/api/v1/chapters?arc=romance-dawn", "ChapterList"],
    ["/api/v1/chapters/id-1", "Chapter"],
    ["/api/v1/chapters/id-3", "Chapter"],
    ["/api/v1/volumes", "VolumeList"],
    ["/api/v1/volumes/1", "Volume"],
    ["/api/v1/volumes/2", "Volume"],
    ["/api/v1/arcs", "ArcList"],
    ["/api/v1/arcs/romance-dawn", "Arc"],
    ["/api/v1/arcs/orange-town", "Arc"],
    ["/api/v1/arcs/romance-dawn/chapters", "ChapterList"],
    ["/api/v1/arcs/romance-dawn/characters", "CharacterList"],
    ["/api/v1/characters", "CharacterList"],
    ["/api/v1/characters/monkey-d-luffy", "Character"],
    ["/api/v1/characters/rob-lucci", "Character"],
    ["/api/v1/devil-fruits", "DevilFruitList"],
    ["/api/v1/devil-fruits/gomu-gomu-no-mi", "DevilFruit"],
    ["/api/v1/devil-fruits/mystery-fruit", "DevilFruit"],
    ["/api/v1/organizations", "OrganizationList"],
    ["/api/v1/organizations/straw-hat-pirates", "Organization"],
    ["/api/v1/organizations/cross-guild", "Organization"],
    ["/api/v1/organizations/straw-hat-pirates/members", "CharacterList"],
    ["/api/v1/search?q=luffy", "SearchResponse"],
    ["/api/v1/search?q=gomu&types=devil-fruits,volumes", "SearchResponse"],
    ["/api/v1/search?q=volume", "SearchResponse"],
    ["/api/v1/search?q=lufy", "SearchResponse"], // fuzzy
    ["/api/v1/search?q=zzzzzz", "SearchResponse"], // nothing
    ["/health", "Health"],
];

test("real responses fit components.schemas (lists and details, members, search, health)", async () => {
    for (const [route, schema] of FITS) {
        const { res, json } = await getJson(route);
        assert.equal(res.status, 200, route);
        assertFits(schema, json, route);
    }
});

test("the real data covers the optional fields of the schemas (so the check above is not empty)", async () => {
    const chapter1 = (await getJson("/api/v1/chapters/id-1")).json;
    for (const field of ["CoverOriginal", "ArcId", "Arc", "Saga", "ShortSummary", "TextRomaji"]) assert.ok(field in chapter1, field);
    const fruit = (await getJson("/api/v1/devil-fruits/gomu-gomu-no-mi")).json;
    assert.ok(fruit.ImageOriginal && fruit.Forms[0].ImageOriginal && fruit.Forms[1].Image === null);
    const group = (await getJson("/api/v1/organizations/straw-hat-pirates")).json;
    assert.ok(group.ImageOriginal && group.OtherImages[0].ImageOriginal);
    const lucci = (await getJson("/api/v1/characters/rob-lucci")).json;
    assert.equal(lucci.HasBounty, false);
    assert.equal(lucci.DebutArc.id, "orange-town");
    const search = (await getJson("/api/v1/search?q=gomu")).json;
    assert.ok(search.results.devilFruits.items.some((item) => item.Image));
    assert.equal((await getJson("/api/v1/search?q=lufy")).json.fuzzy, true);
});

test("an error 404 fits Error (message, and the list of problems of a 400)", async () => {
    const notFound = await getJson("/api/v1/chapters/nope");
    assert.equal(notFound.res.status, 404);
    assertFits("Error", notFound.json, "404");
    const route = await getJson("/nope");
    assert.equal(route.res.status, 404);
    assertFits("Error", route.json, "route not found");
    const bad = await getJson("/api/v1/chapters?perPage=11&page=0");
    assert.equal(bad.res.status, 400);
    assert.ok(bad.json.errors.length > 0);
    assertFits("Error", bad.json, "400");
});

test("a 429 fits Error and carries the headers that the document promises", async () => {
    const limited = await listen({ rateLimits: { ...HIGH_LIMITS, anonymous: 1 } });
    const first = await fetch(`${limited.base}/api/v1/chapters`);
    for (const name of Object.keys(doc.paths["/api/v1/chapters"].get.responses[200].headers)) assert.ok(first.headers.get(name) !== null, name);
    const blocked = await fetch(`${limited.base}/api/v1/chapters`);
    assert.equal(blocked.status, 429);
    assertFits("Error", await blocked.json(), "429");
    for (const name of Object.keys(doc.components.responses.TooManyRequests.headers)) assert.ok(blocked.headers.get(name) !== null, name);
});

test("a 503 of /health fits HealthError", async () => {
    const quietly = console.error;
    console.error = () => {}; // the failed check is logged by design
    try {
        const failing = await listen({ healthCheck: async () => { throw new Error("down"); } });
        const res = await fetch(`${failing.base}/health`);
        assert.equal(res.status, 503);
        assertFits("HealthError", await res.json(), "503");
    } finally {
        console.error = quietly;
    }
});

test("the answers of /auth/me and /account/keys fit User, ApiKeyList and ApiKeyCreated", async () => {
    const asUser = { cookie: sessionCookie };
    const me = await getJson("/auth/me", { headers: asUser });
    assert.equal(me.res.status, 200);
    assertFits("User", me.json, "/auth/me");

    const created = await fetch(`${base}/account/keys`, { method: "POST", headers: { ...asUser, origin: APP_ORIGIN, "content-type": "application/json" }, body: JSON.stringify({ name: "openapi test" }) });
    assert.equal(created.status, 201);
    assertFits("ApiKeyCreated", await created.json(), "POST /account/keys");

    const list = await getJson("/account/keys", { headers: asUser });
    assert.equal(list.res.status, 200);
    assert.ok(list.json.keys.length >= 1);
    assertFits("ApiKeyList", list.json, "GET /account/keys");
    assertFits("Error", (await getJson("/auth/me")).json, "401");
});

test("an undocumented field makes the check fail (this is what keeps the document in sync with the code)", async () => {
    const real = (await getJson("/api/v1/chapters/id-1")).json;
    assertFits("Chapter", real); // as it is: fits
    // Imagine a service starts returning one more field and nobody documents it: the check above fails.
    // To see it with your own eyes, add `Surprise: 1` to a chapter in src/services/chapters.service.js and run this file.
    const check = validatorFor("Chapter");
    assert.equal(check({ ...real, Surprise: 1 }), false);
    assert.match(ajv.errorsText(check.errors), /must NOT have additional properties/);
    // and a documented field with the wrong type fails too
    assert.equal(check({ ...real, Chapter: "1" }), false);
    // and so does a required field that disappears
    const { Text, ...withoutText } = real;
    assert.equal(check(withoutText), false);
});

test("every entity of components.schemas is closed (additionalProperties: false) and every $ref points to one", () => {
    const names = new Set(Object.keys(doc.components.schemas));
    const walk = (node, where) => {
        if (Array.isArray(node)) return node.forEach((item, index) => walk(item, `${where}[${index}]`));
        if (node === null || typeof node !== "object") return;
        if (node.type === "object" && node.properties) assert.equal(node.additionalProperties, false, `${where} is open`);
        if (node.$ref) assert.ok(names.has(node.$ref.replace("#/components/schemas/", "")), `${where} points to ${node.$ref}`);
        for (const [key, value] of Object.entries(node)) walk(value, `${where}.${key}`);
    };
    walk(doc.components.schemas, "components.schemas");
});

// ---------- T4: /docs page ----------

test("docs.js enables Try it out only for GET and does not keep the authorization", async () => {
    const script = await readFile(fileURLToPath(new URL("../public/docs/docs.js", import.meta.url)), "utf-8");
    assert.match(script, /supportedSubmitMethods:\s*\["get"\]/);
    assert.match(script, /persistAuthorization:\s*false/);
    assert.match(script, /url:\s*"\/openapi\.json"/);
    assert.match(script, /displayRequestDuration:\s*true/);
    assert.match(script, /deepLinking:\s*true/);
    assert.match(script, /tryItOutEnabled:\s*false/);
    assert.ok(!/localStorage|sessionStorage|document\.cookie/.test(script));
});

test("GET /docs answers the HTML without a redirect and without inline scripts", async () => {
    const res = await fetch(`${base}/docs`, { redirect: "manual" });
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type"), /^text\/html/);
    assert.equal(res.headers.get("cache-control"), "no-store");
    const html = await res.text();
    const scripts = [...html.matchAll(/<script\b[^>]*>/gi)].map((match) => match[0]);
    assert.ok(scripts.length >= 2);
    for (const tag of scripts) assert.match(tag, /\bsrc="\/docs\//, tag); // every script is a file of ours
    assert.ok(!/<script\b[^>]*>\s*\S/i.test(html.replace(/<script\b[^>]*\bsrc=[^>]*>\s*<\/script>/gi, "")), "inline script");
    assert.ok(!/\son[a-z]+\s*=/i.test(html), "inline event handler");
    // no external resources: everything it loads is served by this app
    assert.ok(!/(src|href)="https?:\/\//i.test(html));
});

test("the files that /docs loads answer 200 (and nothing else of swagger-ui-dist is exposed)", async () => {
    const html = await (await fetch(`${base}/docs`)).text();
    const urls = [...html.matchAll(/(?:src|href)="(\/docs\/[^"]+)"/g)].map((match) => match[1]);
    assert.deepEqual(urls.sort(), ["/docs/assets/swagger-ui-bundle.js", "/docs/assets/swagger-ui.css", "/docs/docs.js"]);
    for (const url of urls) {
        const res = await fetch(`${base}${url}`);
        assert.equal(res.status, 200, url);
        assert.match(res.headers.get("content-type"), url.endsWith(".css") ? /text\/css/ : /javascript/, url);
        assert.ok((await res.arrayBuffer()).byteLength > 100, url);
    }
    for (const hidden of ["swagger-ui-bundle.js.map", "swagger-ui-standalone-preset.js", "index.html", "swagger-initializer.js", "..%2Fpackage.json", "package.json"]) {
        assert.equal((await fetch(`${base}/docs/assets/${hidden}`)).status, 404, hidden);
    }
    // only reads
    assert.equal((await fetch(`${base}/docs/assets/swagger-ui.css`, { method: "POST" })).status, 404);
});

test("the CSP of /docs has no unsafe-inline or unsafe-eval in script-src, and the bundle does not call eval", async () => {
    const csp = (await fetch(`${base}/docs`)).headers.get("content-security-policy");
    const directive = (name) => csp.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name} `)) ?? "";
    const scriptSrc = directive("script-src");
    assert.match(scriptSrc, /'self'/);
    assert.ok(!scriptSrc.includes("unsafe-inline") && !scriptSrc.includes("unsafe-eval"), scriptSrc);
    assert.ok(!directive("default-src").includes("unsafe-eval"));
    // the CSP is the same as for the rest of the app (nothing was relaxed for /docs)
    assert.equal((await fetch(`${base}/health`)).headers.get("content-security-policy"), csp);
    // Swagger UI keeps `new Function("return this")` only as a fallback to find `globalThis`, which a browser never reaches;
    // an explicit eval would be a different story
    const bundle = await (await fetch(`${base}/docs/assets/swagger-ui-bundle.js`)).text();
    assert.ok(!/\beval\s*\(/.test(bundle));
});

test("the exclusion list of the coverage test only holds routes that exist, and none of them is documented", () => {
    const withDebug = createApp({ rateLimits: HIGH_LIMITS, ...repositories(dataFile), imageService: {}, authConfig, debugIp: true });
    const existing = new Set(registeredOperations(withDebug));
    const documented = new Set(documentedOperations(doc));
    for (const name of UNDOCUMENTED_ROUTES) {
        assert.ok(existing.has(name), `${name} is excluded but does not exist`);
        assert.ok(!documented.has(name), `${name} is excluded but documented`);
    }
    assert.ok(!registeredOperations(app).includes("GET /debug/ip")); // off by default
});

// ---------- static assets: cache, favicon, GET /account without login ----------

test("the Swagger UI files are cacheable for a day, while /docs and /account stay no-store", async () => {
    for (const name of ["swagger-ui.css", "swagger-ui-bundle.js"]) {
        const res = await fetch(`${base}/docs/assets/${name}`);
        assert.equal(res.status, 200, name);
        assert.equal(res.headers.get("cache-control"), "public, max-age=86400", name);
        await res.arrayBuffer();
    }
    // a file that is not served keeps the no-store of the 404
    assert.equal((await fetch(`${base}/docs/assets/package.json`)).headers.get("cache-control"), "no-store");
    for (const page of ["/docs", "/account"]) {
        assert.equal((await fetch(`${base}${page}`)).headers.get("cache-control"), "no-store", page);
    }
    assert.equal((await fetch(`${base}/docs/docs.js`)).headers.get("cache-control"), "no-store");
});

test("GET /favicon.svg serves the icon with a one-day cache, and /favicon.ico answers 204 with the same cache", async () => {
    const svg = await fetch(`${base}/favicon.svg`);
    assert.equal(svg.status, 200);
    assert.equal(svg.headers.get("content-type"), "image/svg+xml");
    assert.equal(svg.headers.get("cache-control"), "public, max-age=86400");
    const text = await svg.text();
    assert.match(text, /^<svg\b/);
    // a standalone image: no script, no event handler, no external reference
    assert.ok(!/<script|\son[a-z]+\s*=|https?:\/\/(?!www\.w3\.org\/2000\/svg)/i.test(text));
    const head = await fetch(`${base}/favicon.svg`, { method: "HEAD" });
    assert.equal(head.status, 200);

    const ico = await fetch(`${base}/favicon.ico`);
    assert.equal(ico.status, 204);
    assert.equal(ico.headers.get("cache-control"), "public, max-age=86400");
    assert.equal((await ico.arrayBuffer()).byteLength, 0);
    // only reads
    assert.equal((await fetch(`${base}/favicon.svg`, { method: "POST" })).status, 404);
    assert.equal((await fetch(`${base}/favicon.ico`, { method: "POST" })).status, 404);
});

test("the favicon is linked from /docs and /account and the CSP lets the page load it (img-src has 'self')", async () => {
    for (const page of ["/docs", "/account"]) {
        const html = await (await fetch(`${base}${page}`, { headers: { cookie: "" } })).text();
        assert.match(html, /<link rel="icon" href="\/favicon\.svg" type="image\/svg\+xml">/, page);
    }
    const csp = (await fetch(`${base}/favicon.svg`)).headers.get("content-security-policy");
    const imgSrc = csp.split(";").map((part) => part.trim()).find((part) => part.startsWith("img-src "));
    assert.match(imgSrc, /'self'/);
});

test("GET /account answers the 503 that the document describes when login is not available", async () => {
    assert.ok(doc.paths["/account"].get.responses[503]);
    const unavailable = await listen({ authConfig: undefined, usersRepository: undefined, sessionsRepository: undefined, apiKeysRepository: undefined, githubClient: undefined });
    const res = await fetch(`${unavailable.base}/account`);
    assert.equal(res.status, 503);
    assert.equal(res.headers.get("cache-control"), "no-store");
    assertFits("Error", await res.json(), "GET /account 503");
});

test("GET / sends browsers to /docs (302) and keeps the JSON index for API clients", async () => {
    const html = { accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8" }; // what a browser sends
    const browser = await fetch(`${base}/`, { headers: html, redirect: "manual" });
    assert.equal(browser.status, 302);
    assert.equal(browser.headers.get("location"), "/docs");
    assert.match(browser.headers.get("vary") ?? "", /Accept/i);
    const head = await fetch(`${base}/`, { method: "HEAD", headers: html, redirect: "manual" });
    assert.equal(head.status, 302);
    // the redirect lands on the docs page
    const followed = await fetch(`${base}/`, { headers: html });
    assert.equal(followed.status, 200);
    assert.equal(new URL(followed.url).pathname, "/docs");
    // curl and fetch send */* (or ask for JSON): the index as before
    for (const accept of ["*/*", "application/json"]) {
        const client = await fetch(`${base}/`, { headers: { accept }, redirect: "manual" });
        assert.equal(client.status, 200, accept);
        assert.equal((await client.json()).message, "Welcome to One Piece API");
        assert.match(client.headers.get("vary") ?? "", /Accept/i);
    }
});
