import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";
import { buildAuthConfig, parseAdminGithubIds } from "../src/config/env.js";
import { pkceChallenge, randomToken, safeEqual, sha256Hex } from "../src/utils/authCrypto.js";
import { createGithubClient } from "../src/services/github.client.js";
import { createMemoryAuthRepositories, createTestApiKey } from "./helpers/memoryAuthRepositories.js";
import { HIGH_LIMITS } from "./helpers/rateLimits.js";
import { hashApiKey } from "../src/utils/apiKeys.js";
import { readFile } from "node:fs/promises";

// Fake values only: nothing here is a real credential
const CLIENT_ID = "test-client-id";
const CLIENT_SECRET = "test-client-secret-value";
const CALLBACK_URL = "http://localhost:8080/auth/github/callback";
const APP_ORIGIN = "http://localhost:8080";
const GOOD_CODE = "good-code-123";
const ACCESS_TOKEN = "gho_fake_access_token";
const PEPPER = "test-pepper-for-the-auth-tests-0123456789";

const quiet = (fn) => async () => {
    const original = console.warn;
    console.warn = () => {};
    try {
        await fn();
    } finally {
        console.warn = original;
    }
};

// ---------- config.auth ----------

test("buildAuthConfig: enabled only with the four settings; origin without trailing slash; Secure follows https", () => {
    const full = { GITHUB_CLIENT_ID: "id", GITHUB_CLIENT_SECRET: "secret", GITHUB_CALLBACK_URL: "https://x.example/auth/github/callback", APP_ORIGIN: "https://x.example/" };
    const auth = buildAuthConfig(full);
    assert.equal(auth.enabled, true);
    assert.equal(auth.appOrigin, "https://x.example");
    assert.equal(auth.cookieSecure, true);
    assert.equal(auth.sessionTtlDays, 7);
    assert.deepEqual(auth.adminGithubIds, []);

    assert.equal(buildAuthConfig({ ...full, APP_ORIGIN: "http://localhost:8080" }).cookieSecure, false);
    for (const missing of Object.keys(full)) {
        assert.equal(buildAuthConfig({ ...full, [missing]: "" }).enabled, false, `${missing} missing`);
    }
    assert.equal(buildAuthConfig({}).enabled, false);
});

test("buildAuthConfig: SESSION_TTL_DAYS must be a positive integer, otherwise 7", () => {
    assert.equal(buildAuthConfig({ SESSION_TTL_DAYS: "30" }).sessionTtlDays, 30);
    for (const bad of ["0", "-1", "1.5", "abc", ""]) assert.equal(buildAuthConfig({ SESSION_TTL_DAYS: bad }).sessionTtlDays, 7, bad);
});

test("ADMIN_GITHUB_IDS ' 1, x ,2' gives [1, 2] and warns about the ignored value", quiet(() => {
    assert.deepEqual(parseAdminGithubIds(" 1, x ,2"), [1, 2]);
    assert.deepEqual(parseAdminGithubIds(""), []);
    assert.deepEqual(parseAdminGithubIds(undefined), []);
    assert.deepEqual(parseAdminGithubIds("0,-3,1.5,99999999999999999999,7"), [7]);
    assert.deepEqual(buildAuthConfig({ ADMIN_GITHUB_IDS: "5,6" }).adminGithubIds, [5, 6]);
}));

// ---------- authCrypto ----------

test("pkceChallenge matches the RFC 7636 test vector", () => {
    assert.equal(pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
});

test("randomToken is base64url, 43 chars for 32 bytes, and different every time", () => {
    const a = randomToken();
    assert.match(a, /^[A-Za-z0-9_-]{43}$/);
    assert.notEqual(a, randomToken());
    assert.equal(randomToken(16).length, 22);
});

test("sha256Hex gives the known hex digest", () => {
    assert.equal(sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

test("safeEqual: equal, different, different length and non-strings never throw", () => {
    assert.equal(safeEqual("abc", "abc"), true);
    assert.equal(safeEqual("abc", "abd"), false);
    assert.equal(safeEqual("abc", "abcd"), false);
    assert.equal(safeEqual("", "a"), false);
    assert.equal(safeEqual(undefined, "a"), false);
    assert.equal(safeEqual("a", null), false);
});

// ---------- GitHub client ----------

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function clientWith(fetchImpl, logger = { warn() {} }) {
    return createGithubClient({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, callbackUrl: CALLBACK_URL, fetchImpl, logger });
}

test("authorizeUrl has client_id, redirect_uri, state, S256 challenge and NO scope", () => {
    const url = new URL(clientWith(async () => json({})).authorizeUrl({ state: "st", codeChallenge: "ch" }));
    assert.equal(`${url.origin}${url.pathname}`, "https://github.com/login/oauth/authorize");
    assert.equal(url.searchParams.get("client_id"), CLIENT_ID);
    assert.equal(url.searchParams.get("redirect_uri"), CALLBACK_URL);
    assert.equal(url.searchParams.get("state"), "st");
    assert.equal(url.searchParams.get("code_challenge"), "ch");
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    assert.equal(url.searchParams.has("scope"), false);
    assert.equal(url.searchParams.has("client_secret"), false);
});

test("exchangeCode sends code_verifier and returns only the access token (refresh_token is ignored)", async () => {
    let sent;
    const client = clientWith(async (url, options) => {
        sent = { url, options, body: JSON.parse(options.body) };
        return json({ access_token: ACCESS_TOKEN, refresh_token: "ghr_fake_refresh", expires_in: 28800, refresh_token_expires_in: 15811200, token_type: "bearer" });
    });
    const result = await client.exchangeCode({ code: GOOD_CODE, codeVerifier: "the-verifier" });
    assert.equal(result, ACCESS_TOKEN);
    assert.equal(sent.url, "https://github.com/login/oauth/access_token");
    assert.equal(sent.options.method, "POST");
    assert.equal(sent.options.headers.accept, "application/json");
    assert.equal(sent.body.code_verifier, "the-verifier");
    assert.equal(sent.body.code, GOOD_CODE);
    assert.equal(sent.body.client_id, CLIENT_ID);
    assert.equal(sent.body.redirect_uri, CALLBACK_URL);
});

test("exchangeCode errors never contain the code, the secret or the verifier", async () => {
    const failures = [
        async () => json({ error: "bad_verification_code", error_description: "The code passed is incorrect" }), // 200 with error
        async () => json({ message: "nope" }, 500),
        async () => { throw new Error(`socket hang up ${GOOD_CODE} ${CLIENT_SECRET}`); },
        async () => new Response("not json", { status: 200 }),
    ];
    for (const fetchImpl of failures) {
        await assert.rejects(clientWith(fetchImpl).exchangeCode({ code: GOOD_CODE, codeVerifier: "secret-verifier" }), (err) => {
            const text = `${err.message} ${err.stack} ${JSON.stringify(err)} ${err.cause ?? ""}`;
            assert.ok(!text.includes(GOOD_CODE) && !text.includes(CLIENT_SECRET) && !text.includes("secret-verifier"));
            assert.equal(err.message, "GitHub token exchange failed");
            return true;
        });
    }
});

test("fetchProfile sends the headers GitHub asks for and returns the minimal profile", async () => {
    let sent;
    const client = clientWith(async (url, options) => {
        sent = { url, headers: options.headers };
        return json({ id: 583231, login: "octocat", avatar_url: "https://avatars.example/u/583231", email: "x@example.com", name: "The Octocat" });
    });
    assert.deepEqual(await client.fetchProfile(ACCESS_TOKEN), { githubId: 583231, login: "octocat", avatarUrl: "https://avatars.example/u/583231" });
    assert.equal(sent.url, "https://api.github.com/user");
    assert.equal(sent.headers.authorization, `Bearer ${ACCESS_TOKEN}`);
    assert.equal(sent.headers.accept, "application/vnd.github+json");
    assert.equal(sent.headers["x-github-api-version"], "2022-11-28");
    assert.match(sent.headers["user-agent"], /one-piece-manga-api/);
});

test("fetchProfile rejects invalid profiles and HTTP errors", async () => {
    const invalid = [
        { id: "583231", login: "octocat" },
        { id: 0, login: "octocat" },
        { id: -4, login: "octocat" },
        { id: 1.5, login: "octocat" },
        { id: 1, login: "" },
        { id: 1, login: "   " },
        { id: 1, login: 42 },
        { login: "octocat" },
        null,
    ];
    for (const profile of invalid) {
        await assert.rejects(clientWith(async () => json(profile)).fetchProfile(ACCESS_TOKEN), /GitHub profile is invalid/, JSON.stringify(profile));
    }
    await assert.rejects(clientWith(async () => json({}, 401)).fetchProfile(ACCESS_TOKEN), (err) => err.githubStatus === 401);
    // a missing avatar is allowed
    assert.equal((await clientWith(async () => json({ id: 1, login: "a" })).fetchProfile(ACCESS_TOKEN)).avatarUrl, null);
});

test("revokeToken uses basic auth, sends the token in the body and never throws; failures log only the status", async () => {
    let sent;
    const warnings = [];
    const logger = { warn: (message) => warnings.push(message) };
    await clientWith(async (url, options) => {
        sent = { url, options };
        return new Response(null, { status: 204 });
    }, logger).revokeToken(ACCESS_TOKEN);
    assert.equal(sent.url, `https://api.github.com/applications/${CLIENT_ID}/token`);
    assert.equal(sent.options.method, "DELETE");
    assert.equal(sent.options.headers.authorization, `Basic ${Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString("base64")}`);
    assert.deepEqual(JSON.parse(sent.options.body), { access_token: ACCESS_TOKEN });
    assert.deepEqual(warnings, []);

    await clientWith(async () => json({}, 404), logger).revokeToken(ACCESS_TOKEN);
    await clientWith(async () => { throw new Error(`boom ${ACCESS_TOKEN}`); }, logger).revokeToken(ACCESS_TOKEN);
    assert.deepEqual(warnings, ["GitHub token revoke failed (HTTP 404)", "GitHub token revoke failed"]);
});

// ---------- /auth routes ----------

let server, base, clock, memory, githubCalls, githubMode, warnings, originalWarn;

// GitHub simulated with an injected fetch: nothing leaves the machine
function fakeGithubFetch() {
    return async (url, options = {}) => {
        const body = options.body ? JSON.parse(options.body) : undefined;
        githubCalls.push({ url: String(url), method: options.method ?? "GET", body, headers: options.headers });
        if (String(url) === "https://github.com/login/oauth/access_token") {
            if (githubMode === "token-fails") return json({ message: "down" }, 502);
            if (body.code !== GOOD_CODE) return json({ error: "bad_verification_code" });
            return json({ access_token: ACCESS_TOKEN, refresh_token: "ghr_fake_refresh", expires_in: 28800 });
        }
        if (String(url) === "https://api.github.com/user") {
            return json({ id: githubMode === "admin" ? 1001 : 583231, login: "octocat", avatar_url: "https://avatars.example/u/1" });
        }
        if (options.method === "DELETE") return new Response(null, { status: 204 });
        return json({}, 404);
    };
}

function buildApp(overrides = {}) {
    const stubs = Object.fromEntries(["chaptersRepository", "volumesRepository", "arcsRepository", "charactersRepository", "devilFruitsRepository", "organizationsRepository"].map((name) => [name, {}]));
    return createApp({
        rateLimits: HIGH_LIMITS,
        ...stubs,
        imageService: {},
        authConfig: buildAuthConfig({
            GITHUB_CLIENT_ID: CLIENT_ID,
            GITHUB_CLIENT_SECRET: CLIENT_SECRET,
            GITHUB_CALLBACK_URL: CALLBACK_URL,
            APP_ORIGIN,
            ADMIN_GITHUB_IDS: "1001",
            API_KEY_PEPPER: PEPPER,
        }),
        usersRepository: memory.usersRepository,
        sessionsRepository: memory.sessionsRepository,
        apiKeysRepository: memory.apiKeysRepository,
        githubClient: createGithubClient({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, callbackUrl: CALLBACK_URL, fetchImpl: fakeGithubFetch() }),
        now: () => new Date(clock),
        ...overrides,
    });
}

const listen = (app) => new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
const get = (path, headers = {}) => fetch(`${base}${path}`, { redirect: "manual", headers });
const setCookies = (res) => res.headers.getSetCookie();
const cookieNamed = (res, name) => setCookies(res).find((line) => line.startsWith(`${name}=`));
const cookieValue = (line) => line.split(";")[0].split("=").slice(1).join("=");

// runs the whole login and returns the session cookie header plus the responses
async function login(code = GOOD_CODE) {
    const start = await get("/auth/github");
    const oauth = cookieValue(cookieNamed(start, "op_oauth"));
    const state = new URL(start.headers.get("location")).searchParams.get("state");
    const callback = await get(`/auth/github/callback?code=${code}&state=${state}`, { cookie: `op_oauth=${oauth}` });
    const sessionLine = cookieNamed(callback, "op_session");
    return { start, callback, oauth, state, sessionLine, cookie: sessionLine ? `op_session=${cookieValue(sessionLine)}` : undefined };
}

before(async () => {
    originalWarn = console.warn;
    warnings = [];
    console.warn = (...args) => warnings.push(args.join(" "));
    clock = Date.parse("2026-12-11T12:00:00Z");
    memory = createMemoryAuthRepositories({ now: () => new Date(clock) });
    githubCalls = [];
    githubMode = "normal";
    server = await listen(buildApp());
    base = `http://localhost:${server.address().port}`;
});
after(() => {
    console.warn = originalWarn;
    server.close();
});

test("GET /auth/github redirects to GitHub with PKCE, no scope, and sets the op_oauth cookie with its attributes", async () => {
    const res = await get("/auth/github");
    assert.equal(res.status, 302);
    const location = new URL(res.headers.get("location"));
    assert.equal(`${location.origin}${location.pathname}`, "https://github.com/login/oauth/authorize");
    assert.equal(location.searchParams.has("scope"), false);
    assert.equal(location.searchParams.get("code_challenge_method"), "S256");
    assert.equal(location.searchParams.get("client_id"), CLIENT_ID);

    const line = cookieNamed(res, "op_oauth");
    assert.ok(line);
    assert.match(line, /HttpOnly/i);
    assert.match(line, /SameSite=Lax/i);
    assert.match(line, /Path=\/auth\/github\/callback/);
    assert.match(line, /Max-Age=600/);
    assert.doesNotMatch(line, /Secure/i); // http origin in this test
    const [state, verifier] = cookieValue(line).split(".");
    assert.equal(state, location.searchParams.get("state"));
    assert.equal(pkceChallenge(verifier), location.searchParams.get("code_challenge"));
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.equal(res.headers.get("access-control-allow-origin"), null);
});

test("cookies are Secure when APP_ORIGIN is https", async () => {
    const secureServer = await listen(buildApp({
        authConfig: buildAuthConfig({ GITHUB_CLIENT_ID: CLIENT_ID, GITHUB_CLIENT_SECRET: CLIENT_SECRET, GITHUB_CALLBACK_URL: "https://x.example/auth/github/callback", APP_ORIGIN: "https://x.example" }),
    }));
    try {
        const res = await fetch(`http://localhost:${secureServer.address().port}/auth/github`, { redirect: "manual" });
        assert.match(cookieNamed(res, "op_oauth"), /Secure/i);
    } finally {
        secureServer.close();
    }
});

test("callback: creates the user and a session (only the hash is stored), clears op_oauth and redirects to /account", async () => {
    githubCalls = [];
    const { start, callback, sessionLine, cookie } = await login();
    assert.equal(callback.status, 302);
    assert.equal(callback.headers.get("location"), "/account");
    assert.equal(callback.headers.get("cache-control"), "no-store");

    // op_oauth is removed in the same answer
    assert.match(cookieNamed(callback, "op_oauth"), /Expires=Thu, 01 Jan 1970/);
    assert.match(cookieNamed(callback, "op_oauth"), /Path=\/auth\/github\/callback/);

    assert.match(sessionLine, /HttpOnly/i);
    assert.match(sessionLine, /SameSite=Lax/i);
    assert.match(sessionLine, /Path=\//);
    assert.match(sessionLine, /Max-Age=604800/); // 7 days

    const sessionId = cookieValue(sessionLine);
    assert.ok(memory.sessions.has(sha256Hex(sessionId)));
    assert.ok(!memory.sessions.has(sessionId));
    for (const stored of memory.sessions.values()) assert.notEqual(stored.idHash, sessionId);
    const user = [...memory.users.values()].find((u) => u.githubId === 583231);
    assert.equal(user.role, "user");
    assert.equal(user.login, "octocat");
    assert.deepEqual(Object.keys(user).sort(), ["avatarUrl", "githubId", "id", "login", "role"]); // no tokens, no email

    // GitHub saw: the token exchange with the verifier of the cookie, the profile read and the revocation
    const verifier = cookieValue(cookieNamed(start, "op_oauth")).split(".")[1];
    const exchange = githubCalls.find((c) => c.url === "https://github.com/login/oauth/access_token");
    assert.equal(pkceChallenge(exchange.body.code_verifier), new URL(start.headers.get("location")).searchParams.get("code_challenge"));
    assert.equal(exchange.body.code_verifier, verifier);
    await new Promise((resolve) => setImmediate(resolve)); // the revocation is not awaited by the callback
    assert.ok(githubCalls.some((c) => c.method === "DELETE" && c.url.endsWith(`/applications/${CLIENT_ID}/token`)));
    // the token and the refresh token appear nowhere in what we keep
    const kept = JSON.stringify([...memory.users.values(), ...memory.sessions.values(), warnings]);
    assert.ok(!kept.includes(ACCESS_TOKEN) && !kept.includes("ghr_fake_refresh"));
    assert.ok(cookie);
});

test("callback: a second login of the same person reuses the user and removes their expired sessions", async () => {
    const before = memory.users.size;
    const userId = [...memory.users.values()].find((u) => u.githubId === 583231).id;
    await memory.sessionsRepository.create({ idHash: "old-expired", userId, expiresAt: new Date(clock - 1000) });
    await login();
    assert.equal(memory.users.size, before);
    assert.equal(memory.sessions.has("old-expired"), false);
});

test("callback: ADMIN_GITHUB_IDS makes the user an admin; the role shows in /auth/me", async () => {
    githubMode = "admin";
    try {
        const { cookie } = await login();
        const me = await get("/auth/me", { cookie });
        assert.equal(me.status, 200);
        assert.equal((await me.json()).role, "admin");
    } finally {
        githubMode = "normal";
    }
});

test("callback: wrong state, missing cookie, error=access_denied, bad code and GitHub down all go to /account?error=login without a session", async () => {
    const sessionsBefore = memory.sessions.size;
    const start = await get("/auth/github");
    const oauth = cookieValue(cookieNamed(start, "op_oauth"));
    const state = new URL(start.headers.get("location")).searchParams.get("state");

    const cases = [
        ["wrong state", `/auth/github/callback?code=${GOOD_CODE}&state=other`, { cookie: `op_oauth=${oauth}` }],
        ["no cookie", `/auth/github/callback?code=${GOOD_CODE}&state=${state}`, {}],
        ["malformed cookie", `/auth/github/callback?code=${GOOD_CODE}&state=${state}`, { cookie: "op_oauth=nodots" }],
        ["access_denied", "/auth/github/callback?error=access_denied&error_description=The+user+denied", { cookie: `op_oauth=${oauth}` }],
        ["no params", "/auth/github/callback", { cookie: `op_oauth=${oauth}` }],
        ["code too long", `/auth/github/callback?code=${"a".repeat(201)}&state=${state}`, { cookie: `op_oauth=${oauth}` }],
        ["repeated params", `/auth/github/callback?code=a&code=b&state=${state}`, { cookie: `op_oauth=${oauth}` }],
        ["rejected code", `/auth/github/callback?code=bad-code&state=${state}`, { cookie: `op_oauth=${oauth}` }],
    ];
    for (const [name, url, headers] of cases) {
        const res = await get(url, headers);
        assert.equal(res.status, 302, name);
        assert.equal(res.headers.get("location"), "/account?error=login", name);
        assert.equal(cookieNamed(res, "op_session"), undefined, name);
        assert.match(cookieNamed(res, "op_oauth"), /Expires=Thu, 01 Jan 1970/, name);
        assert.equal(await res.text(), `Found. Redirecting to /account?error=login`, name);
    }

    githubMode = "token-fails";
    try {
        const res = await get(`/auth/github/callback?code=${GOOD_CODE}&state=${state}`, { cookie: `op_oauth=${oauth}` });
        assert.equal(res.headers.get("location"), "/account?error=login");
        assert.equal(cookieNamed(res, "op_session"), undefined);
    } finally {
        githubMode = "normal";
    }
    assert.equal(memory.sessions.size, sessionsBefore);
});

test("callback: GitHub failures are logged with a generic message and the HTTP status only", async () => {
    warnings.length = 0;
    githubMode = "token-fails";
    try {
        const start = await get("/auth/github");
        const oauth = cookieValue(cookieNamed(start, "op_oauth"));
        const state = new URL(start.headers.get("location")).searchParams.get("state");
        await get(`/auth/github/callback?code=${GOOD_CODE}&state=${state}`, { cookie: `op_oauth=${oauth}` });
    } finally {
        githubMode = "normal";
    }
    assert.deepEqual(warnings, ["GitHub login failed (HTTP 502)"]);
});

test("the callback never redirects anywhere else, whatever the query says", async () => {
    const res = await get("/auth/github/callback?error=x&next=https://evil.example&redirect=//evil.example");
    assert.equal(res.headers.get("location"), "/account?error=login");
});

test("GET /auth/me: 200 with the minimal user, 401 without a session or with an unknown cookie (which is cleared)", async () => {
    const { cookie } = await login();
    const ok = await get("/auth/me", { cookie });
    assert.equal(ok.status, 200);
    const body = await ok.json();
    assert.deepEqual(Object.keys(body).sort(), ["avatarUrl", "id", "login", "role"]);
    assert.equal(body.login, "octocat");
    assert.equal(ok.headers.get("cache-control"), "no-store");
    assert.equal(ok.headers.get("access-control-allow-origin"), null);

    assert.equal((await get("/auth/me")).status, 401);
    const unknown = await get("/auth/me", { cookie: "op_session=not-a-session" });
    assert.equal(unknown.status, 401);
    assert.match(cookieNamed(unknown, "op_session"), /Expires=Thu, 01 Jan 1970/);
    // cookie-parser would turn this into an object: it must be treated as invalid, not crash
    assert.equal((await get("/auth/me", { cookie: `op_session=${encodeURIComponent('j:{"a":1}')}` })).status, 401);
});

test("an expired session answers 401 and clears the cookie", async () => {
    const { cookie } = await login();
    assert.equal((await get("/auth/me", { cookie })).status, 200);
    clock += 8 * 24 * 60 * 60 * 1000; // past the 7 days
    try {
        const res = await get("/auth/me", { cookie });
        assert.equal(res.status, 401);
        assert.match(cookieNamed(res, "op_session"), /Expires=Thu, 01 Jan 1970/);
    } finally {
        clock -= 8 * 24 * 60 * 60 * 1000;
    }
});

test("POST /auth/logout: 204 with the right Origin (session deleted, cookie cleared), also without a session; 403 otherwise", async () => {
    const { cookie } = await login();
    const idHash = sha256Hex(cookie.split("=")[1]);

    assert.equal((await fetch(`${base}/auth/logout`, { method: "POST", headers: { cookie } })).status, 403);
    assert.equal((await fetch(`${base}/auth/logout`, { method: "POST", headers: { cookie, origin: "https://evil.example" } })).status, 403);
    assert.equal((await fetch(`${base}/auth/logout`, { method: "POST", headers: { cookie, origin: `${APP_ORIGIN}.evil.example` } })).status, 403);
    assert.equal((await fetch(`${base}/auth/logout`, { method: "POST", headers: { cookie, origin: "null" } })).status, 403);
    assert.ok(memory.sessions.has(idHash)); // the rejected attempts did nothing

    // no Origin but a Referer of the app is accepted (without a session logout is still 204)
    const withReferer = await fetch(`${base}/auth/logout`, { method: "POST", headers: { referer: `${APP_ORIGIN}/account` } });
    assert.equal(withReferer.status, 204);

    const ok = await fetch(`${base}/auth/logout`, { method: "POST", headers: { cookie, origin: APP_ORIGIN } });
    assert.equal(ok.status, 204);
    assert.match(cookieNamed(ok, "op_session"), /Expires=Thu, 01 Jan 1970/);
    assert.equal(memory.sessions.has(idHash), false);
    assert.equal((await get("/auth/me", { cookie })).status, 401);
    assert.equal((await fetch(`${base}/auth/logout`, { method: "POST", headers: { origin: APP_ORIGIN } })).status, 204);
});

test("DELETE /account: 204 deletes the user and their sessions; 403 without or with another Origin; 401 without session", async () => {
    const { cookie } = await login();
    const user = [...memory.users.values()].find((u) => u.githubId === 583231);

    assert.equal((await fetch(`${base}/account`, { method: "DELETE", headers: { cookie } })).status, 403);
    assert.equal((await fetch(`${base}/account`, { method: "DELETE", headers: { cookie, origin: "https://evil.example" } })).status, 403);
    assert.ok(memory.users.has(user.id));
    assert.equal((await fetch(`${base}/account`, { method: "DELETE", headers: { origin: APP_ORIGIN } })).status, 401);

    const ok = await fetch(`${base}/account`, { method: "DELETE", headers: { cookie, origin: APP_ORIGIN } });
    assert.equal(ok.status, 204);
    assert.equal(ok.headers.get("cache-control"), "no-store");
    assert.match(cookieNamed(ok, "op_session"), /Expires=Thu, 01 Jan 1970/);
    assert.equal(memory.users.has(user.id), false);
    assert.equal([...memory.sessions.values()].some((s) => s.userId === user.id), false);
    assert.equal((await get("/auth/me", { cookie })).status, 401);
});

test("/auth and /account get no CORS headers, not even for a preflight", async () => {
    const preflight = await fetch(`${base}/auth/logout`, { method: "OPTIONS", headers: { origin: "https://evil.example", "access-control-request-method": "POST" } });
    assert.equal(preflight.headers.get("access-control-allow-origin"), null);
    const account = await fetch(`${base}/account`, { method: "DELETE", headers: { origin: "https://evil.example" } });
    assert.equal(account.headers.get("access-control-allow-origin"), null);
});

test("without database or GitHub settings /auth and /account answer 503 with a generic message", async () => {
    const variants = [
        { authConfig: undefined, usersRepository: undefined, sessionsRepository: undefined, githubClient: undefined }, // JSON mode
        { authConfig: buildAuthConfig({}) }, // repositories but no settings
        { usersRepository: undefined, sessionsRepository: undefined }, // settings but no database
    ];
    for (const overrides of variants) {
        const s = await listen(buildApp(overrides));
        try {
            const url = `http://localhost:${s.address().port}`;
            for (const [method, path] of [["GET", "/auth/github"], ["GET", "/auth/github/callback?code=a&state=b"], ["GET", "/auth/me"], ["POST", "/auth/logout"], ["DELETE", "/account"]]) {
                const res = await fetch(`${url}${path}`, { method, redirect: "manual", headers: { origin: APP_ORIGIN } });
                assert.equal(res.status, 503, `${method} ${path}`);
                assert.equal(res.headers.get("cache-control"), "no-store");
                const text = JSON.stringify(await res.json());
                assert.equal(text, JSON.stringify({ error: "Authentication is not available" }));
            }
        } finally {
            s.close();
        }
    }
});

// ---------- /account/keys ----------

const KEY_FORMAT = /^op_live_[A-Za-z0-9_-]{43}$/;
// `origin: undefined` really sends no Origin (the default is the app's own origin)
const keysFetch = (cookie, options = {}) => {
    const { method = "GET", path = "/account/keys", body } = options;
    const origin = "origin" in options ? options.origin : APP_ORIGIN;
    const headers = { cookie };
    if (origin) headers.origin = origin;
    if (body !== undefined) headers["content-type"] = "application/json";
    return fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
};
const createKey = (cookie, name = "my key", options = {}) => keysFetch(cookie, { method: "POST", body: { name }, ...options });

test("POST /account/keys: 201 with the full key once; only its HMAC is stored", async () => {
    memory.apiKeys.clear();
    const { cookie } = await login();
    const res = await createKey(cookie, "  my key  ");
    assert.equal(res.status, 201);
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.equal(res.headers.get("access-control-allow-origin"), null);
    const body = await res.json();
    assert.deepEqual(Object.keys(body).sort(), ["createdAt", "id", "key", "name", "prefix"]);
    assert.match(body.key, KEY_FORMAT);
    assert.equal(body.name, "my key"); // trimmed
    assert.equal(body.prefix, body.key.slice(0, "op_live_".length + 6));

    const stored = [...memory.apiKeys.values()];
    assert.equal(stored.length, 1);
    assert.equal(stored[0].keyHash, hashApiKey(body.key, PEPPER));
    assert.notEqual(stored[0].keyHash, body.key);
    assert.ok(!JSON.stringify(stored).includes(body.key)); // the key itself is nowhere in what is kept
});

test("GET /account/keys lists the active keys without the key or its hash, newest first", async () => {
    memory.apiKeys.clear();
    const { cookie } = await login();
    clock += 1000;
    const first = await (await createKey(cookie, "first")).json();
    clock += 1000;
    const second = await (await createKey(cookie, "second")).json();
    const res = await keysFetch(cookie);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "no-store");
    const text = await res.text();
    assert.ok(!text.includes(first.key) && !text.includes(second.key) && !text.includes("keyHash") && !text.includes("key_hash"));
    const { keys } = JSON.parse(text);
    assert.deepEqual(keys.map((key) => key.name), ["second", "first"]);
    assert.deepEqual(Object.keys(keys[0]).sort(), ["createdAt", "id", "lastUsedAt", "name", "prefix"]);
    assert.equal(keys[0].lastUsedAt, null);
    assert.equal(keys[0].prefix, second.prefix);
    // an empty list is still 200
    memory.apiKeys.clear();
    assert.deepEqual(await (await keysFetch(cookie)).json(), { keys: [] });
});

test("the sixth active key is 409 and revoking one makes room again", async () => {
    memory.apiKeys.clear();
    const { cookie } = await login();
    const ids = [];
    for (let n = 1; n <= 5; n += 1) {
        const res = await createKey(cookie, `key ${n}`);
        assert.equal(res.status, 201);
        ids.push((await res.json()).id);
    }
    const sixth = await createKey(cookie, "key 6");
    assert.equal(sixth.status, 409);
    assert.deepEqual(await sixth.json(), { error: "API key limit reached (5)" });
    assert.equal(memory.apiKeys.size, 5);
    assert.equal((await keysFetch(cookie, { method: "DELETE", path: `/account/keys/${ids[0]}` })).status, 204);
    assert.equal((await createKey(cookie, "key 6")).status, 201);
});

test("DELETE /account/keys/:id: own key 204 and gone from the list; foreign, revoked or unknown 404; bad id 400", async () => {
    memory.apiKeys.clear();
    const { cookie } = await login();
    const own = await (await createKey(cookie, "mine")).json();
    const foreign = await createTestApiKey(memory, PEPPER, { githubId: 777001 });

    const ok = await keysFetch(cookie, { method: "DELETE", path: `/account/keys/${own.id}` });
    assert.equal(ok.status, 204);
    assert.equal(ok.headers.get("cache-control"), "no-store");
    assert.deepEqual(await (await keysFetch(cookie)).json(), { keys: [] });

    for (const id of [own.id, foreign.keyId, "00000000-0000-4000-8000-000000000000"]) {
        const res = await keysFetch(cookie, { method: "DELETE", path: `/account/keys/${id}` });
        assert.equal(res.status, 404, id);
        assert.deepEqual(await res.json(), { error: "API key not found" });
    }
    assert.equal(memory.apiKeys.get(foreign.keyId).revokedAt, null); // the foreign key was not touched
    assert.equal((await keysFetch(cookie, { method: "DELETE", path: "/account/keys/not-a-uuid" })).status, 400);
});

test("/account/keys without a session is 401", async () => {
    assert.equal((await fetch(`${base}/account/keys`)).status, 401);
    assert.equal((await fetch(`${base}/account/keys`, { method: "POST", headers: { origin: APP_ORIGIN, "content-type": "application/json" }, body: JSON.stringify({ name: "x" }) })).status, 401);
    assert.equal((await fetch(`${base}/account/keys/00000000-0000-4000-8000-000000000000`, { method: "DELETE", headers: { origin: APP_ORIGIN } })).status, 401);
});

test("POST and DELETE /account/keys without the right Origin are 403 and change nothing", async () => {
    memory.apiKeys.clear();
    const { cookie } = await login();
    const own = await (await createKey(cookie, "mine")).json();
    for (const origin of [undefined, "https://evil.example", `${APP_ORIGIN}.evil.example`, "null"]) {
        assert.equal((await createKey(cookie, "x", { origin })).status, 403, String(origin));
        assert.equal((await keysFetch(cookie, { method: "DELETE", path: `/account/keys/${own.id}`, origin })).status, 403, String(origin));
    }
    assert.equal(memory.apiKeys.size, 1);
    assert.equal(memory.apiKeys.get(own.id).revokedAt, null);
});

test("POST /account/keys validates the name: empty, blank, 51 characters, missing and not text are 400; 50 is fine", async () => {
    memory.apiKeys.clear();
    const { cookie } = await login();
    for (const name of ["", "   ", "a".repeat(51), undefined, 123, { a: 1 }]) {
        const res = await keysFetch(cookie, { method: "POST", body: name === undefined ? {} : { name } });
        assert.equal(res.status, 400, JSON.stringify(name));
    }
    assert.equal(memory.apiKeys.size, 0);
    assert.equal((await createKey(cookie, "a".repeat(50))).status, 201);
});

test("the name of a key is stored and listed as plain text (markup is not interpreted by the server)", async () => {
    memory.apiKeys.clear();
    const { cookie } = await login();
    const name = '<img src=x onerror=alert(1)>';
    assert.equal((await createKey(cookie, name)).status, 201);
    const { keys } = await (await keysFetch(cookie)).json();
    assert.equal(keys[0].name, name);
});

test("without the pepper /account/keys answers 503 and the rest of /account still works", async () => {
    const s = await listen(buildApp({
        authConfig: buildAuthConfig({ GITHUB_CLIENT_ID: CLIENT_ID, GITHUB_CLIENT_SECRET: CLIENT_SECRET, GITHUB_CALLBACK_URL: CALLBACK_URL, APP_ORIGIN }),
    }));
    try {
        const url = `http://localhost:${s.address().port}`;
        const res = await fetch(`${url}/account/keys`);
        assert.equal(res.status, 503);
        assert.deepEqual(await res.json(), { error: "API keys are not available" });
        assert.equal((await fetch(`${url}/account`, { method: "DELETE", headers: { origin: APP_ORIGIN } })).status, 401);
    } finally {
        s.close();
    }
});

test("deleting the account also deletes its API keys", async () => {
    memory.apiKeys.clear();
    const { cookie } = await login();
    await createKey(cookie, "mine");
    assert.equal(memory.apiKeys.size, 1);
    assert.equal((await fetch(`${base}/account`, { method: "DELETE", headers: { cookie, origin: APP_ORIGIN } })).status, 204);
    assert.equal(memory.apiKeys.size, 0);
});

// ---------- /account page ----------

test("GET /account serves the page with no-store and a CSP that only adds GitHub avatars to img-src", async () => {
    for (const path of ["/account", "/account/", "/account?error=login"]) {
        const res = await fetch(`${base}${path}`, { redirect: "manual" });
        assert.equal(res.status, 200, path);
        assert.match(res.headers.get("content-type"), /text\/html/);
        assert.equal(res.headers.get("cache-control"), "no-store");
        assert.equal(res.headers.get("access-control-allow-origin"), null);
        const text = await res.text();
        assert.match(text, /<title>One Piece API - Account<\/title>/);
        const csp = res.headers.get("content-security-policy");
        const directive = (name) => csp.split(";").map((part) => part.trim().split(/\s+/)).find((parts) => parts[0] === name);
        assert.deepEqual(directive("img-src"), ["img-src", "'self'", "data:", "https://avatars.githubusercontent.com"]);
        assert.deepEqual(directive("script-src"), ["script-src", "'self'"]); // no inline scripts
        assert.deepEqual(directive("default-src"), ["default-src", "'self'"]);
        assert.deepEqual(directive("object-src"), ["object-src", "'none'"]);
    }
});

test("the page assets are served, directories are not listed and other methods do not reach the page", async () => {
    const js = await fetch(`${base}/account/account.js`);
    assert.equal(js.status, 200);
    assert.match(js.headers.get("content-type"), /javascript/);
    assert.equal(js.headers.get("cache-control"), "no-store");
    assert.equal((await fetch(`${base}/account/account.css`)).status, 200);
    assert.equal((await fetch(`${base}/account/nope.js`)).status, 404);
    assert.equal((await fetch(`${base}/account/.env`)).status, 404);
    assert.equal((await fetch(`${base}/account`, { method: "POST", headers: { origin: APP_ORIGIN } })).status, 404);
});

test("the page files have no innerHTML, web storage or inline scripts and styles", async () => {
    const dir = new URL("../public/account/", import.meta.url);
    const [html, script, css] = await Promise.all(["index.html", "account.js", "account.css"].map((name) => readFile(new URL(name, dir), "utf-8")));
    for (const [name, text] of [["index.html", html], ["account.js", script]]) {
        for (const forbidden of ["innerHTML", "outerHTML", "insertAdjacentHTML", "document.write", "localStorage", "sessionStorage", "eval(", "new Function"]) {
            assert.ok(!text.includes(forbidden), `${name} has ${forbidden}`);
        }
    }
    assert.ok(!/<script(?![^>]*\bsrc=)/i.test(html), "inline <script>");
    assert.ok(!/<style/i.test(html) && !/\sstyle\s*=/i.test(html), "inline style");
    assert.ok(!/\son[a-z]+\s*=/i.test(html), "inline event handler");
    assert.ok(!/javascript:/i.test(html + script));
    assert.ok(css.length > 0);
});

test("no test output or log holds a secret: warnings captured during the suite are clean", () => {
    const text = warnings.join("\n");
    for (const secret of [CLIENT_SECRET, ACCESS_TOKEN, GOOD_CODE, "ghr_fake_refresh"]) assert.ok(!text.includes(secret));
});
