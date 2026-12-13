import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import express from "express";
import cookieParser from "cookie-parser";
import { createChaptersService } from "./services/chapters.service.js";
import { createVolumesService } from "./services/volumes.service.js";
import { createArcsService } from "./services/arcs.service.js";
import { createCharactersService } from "./services/characters.service.js";
import { createDevilFruitsService } from "./services/devilFruits.service.js";
import { createOrganizationsService } from "./services/organizations.service.js";
import { createSearchService } from "./services/search.service.js";
import { createChaptersController } from "./controllers/chapters.controller.js";
import { createVolumesController } from "./controllers/volumes.controller.js";
import { createArcsController } from "./controllers/arcs.controller.js";
import { createCharactersController } from "./controllers/characters.controller.js";
import { createDevilFruitsController } from "./controllers/devilFruits.controller.js";
import { createOrganizationsController } from "./controllers/organizations.controller.js";
import { createAuthService } from "./services/auth.service.js";
import { createAuthController } from "./controllers/auth.controller.js";
import { createApiKeysService } from "./services/apiKeys.service.js";
import { createAccountController } from "./controllers/account.controller.js";
import { createSearchController } from "./controllers/search.controller.js";
import { createHealthController } from "./controllers/health.controller.js";
import { createRouter } from "./routes/index.js";
import { apiKeyAuth, requireAdmin } from "./middlewares/apiKeyAuth.js";
import { createUpload } from "./middlewares/upload.js";
import { errorHandler, notFound } from "./middlewares/errorHandler.js";
import { securityHeaders, readOnlyCors } from "./middlewares/security.js";
import { cacheControl } from "./middlewares/cache.js";
import { loadSession } from "./middlewares/session.js";
import { requireSameOrigin } from "./middlewares/sameOrigin.js";
import { rateLimit, clientIp } from "./middlewares/rateLimit.js";
import { createMemoryStore } from "./rateLimit/memoryStore.js";
import { createFallbackStore } from "./rateLimit/fallbackStore.js";
import { RATE_LIMIT_DEFAULTS } from "./rateLimit/slidingWindow.js";
import { httpError } from "./utils/httpError.js";
import { buildOpenApiDocument } from "./docs/openapi.js";

// The static /account page (HTML, JS and CSS written by hand, no build step)
const accountDir = fileURLToPath(new URL("../public/account", import.meta.url));
// The static /docs page (index.html and docs.js, also by hand) and the only two files of Swagger UI it needs,
// served from node_modules so nothing comes from a CDN
const docsDir = fileURLToPath(new URL("../public/docs", import.meta.url));
const swaggerUiDir = createRequire(import.meta.url)("swagger-ui-dist/absolute-path.js")();
const SWAGGER_UI_FILES = new Set(["swagger-ui.css", "swagger-ui-bundle.js"]);
const faviconFile = fileURLToPath(new URL("../public/favicon.svg", import.meta.url));
// Static assets without a hash in their name (Swagger UI files, favicon): one day is the compromise between
// not downloading them on every visit and picking up a new version after an upgrade
const STATIC_ASSET_CACHE = "public, max-age=86400";

// Builds the Express app from its dependencies (no listen, no env access): easy to test.
export function createApp({ chaptersRepository, volumesRepository, arcsRepository, charactersRepository, devilFruitsRepository, organizationsRepository, imageService, uploadMaxBytes = 5 * 1024 * 1024, coverWidth = 600, cacheMaxAge = 300, healthCheck = async () => {}, healthDatabase = "json", healthTimeoutMs = 2000, authConfig, usersRepository, sessionsRepository, apiKeysRepository, githubClient, now = () => new Date(), trustProxy = false, debugIp = false, rateLimitStore, ipShieldStore, rateLimits = {} }) {
    const app = express();
    // Only a number of proxies (never `true`): see TRUST_PROXY in the README
    if (typeof trustProxy === "number") app.set("trust proxy", trustProxy);

    // Rate limit: the shield counts per IP in memory on every route (before the key is checked); the identity layer
    // (key or IP) and /auth use `rateLimitStore` (Redis with in-memory fallback). Tests inject small limits and fake clocks.
    const limits = { ...RATE_LIMIT_DEFAULTS, ...rateLimits };
    const windowMs = limits.windowSeconds * 1000;
    const identityStore = rateLimitStore ?? createFallbackStore({ fallback: createMemoryStore() });
    const shieldStore = ipShieldStore ?? createMemoryStore();
    const ipShield = rateLimit({ store: shieldStore, limit: limits.ip, windowMs, nameFor: (req) => `ip-shield:${clientIp(req)}` });
    // login flow only (GET /auth/github and its callback), per IP; /auth/me and logout only have the shield
    const authLimit = rateLimit({ store: identityStore, limit: limits.auth, windowMs, nameFor: (req) => `auth:ip:${clientIp(req)}` });
    // actions that change the account (keys, delete account), per user: two users behind the same IP do not share it. After requireUser
    const accountLimit = rateLimit({ store: identityStore, limit: limits.auth, windowMs, nameFor: (req) => `account:${req.user.id}` });
    // CORS preflights (OPTIONS) do not count in the identity layer; a request is either with a key or without it
    const isPreflight = (req) => req.method === "OPTIONS";
    const keyLimit = rateLimit({ store: identityStore, limit: limits.apiKey, windowMs, nameFor: (req) => `key:${req.auth.keyId}`, skip: (req) => isPreflight(req) || !req.auth });
    const anonymousLimit = rateLimit({ store: identityStore, limit: limits.anonymous, windowMs, nameFor: (req) => `ip:${clientIp(req)}`, skip: (req) => isPreflight(req) || Boolean(req.auth) });

    const chaptersService = createChaptersService({ chaptersRepository, arcsRepository, imageService, coverWidth });
    const chaptersController = createChaptersController({ chaptersService });
    const volumesService = createVolumesService({ chaptersRepository, volumesRepository, coverWidth });
    const volumesController = createVolumesController({ volumesService });
    const arcsService = createArcsService({ arcsRepository });
    const charactersService = createCharactersService({ charactersRepository, arcsRepository, devilFruitsRepository, organizationsRepository });
    const arcsController = createArcsController({ arcsService, chaptersService, charactersService });
    const charactersController = createCharactersController({ charactersService });
    const devilFruitsService = createDevilFruitsService({ devilFruitsRepository, imageWidth: coverWidth });
    const devilFruitsController = createDevilFruitsController({ devilFruitsService });
    const organizationsService = createOrganizationsService({ organizationsRepository, imageWidth: coverWidth });
    const organizationsController = createOrganizationsController({ organizationsService, charactersService });

    const searchService = createSearchService({ charactersRepository, devilFruitsRepository, organizationsRepository, arcsRepository, chaptersRepository, volumesRepository, imageWidth: coverWidth });
    const searchController = createSearchController({ searchService });

    const healthController = createHealthController({ healthCheck, database: healthDatabase, timeoutMs: healthTimeoutMs, cacheMs: limits.healthCacheSeconds * 1000, now: () => now().getTime(), rateLimitMode: () => identityStore.mode() });

    // Login needs PostgreSQL (users and sessions) and the GitHub settings: without them /auth and /account answer 503
    const authAvailable = Boolean(authConfig?.enabled && usersRepository && sessionsRepository && githubClient);
    const authUnavailable = (req, res, next) => next(httpError(503, "Authentication is not available"));
    // API keys also need the pepper that hashes them; without it /account/keys answers 503
    const apiKeyPepper = authConfig?.apiKeyPepper ?? "";
    let authController, accountController, authLoadSession, authSameOrigin;
    if (authAvailable) {
        const authService = createAuthService({ githubClient, usersRepository, sessionsRepository, authConfig, now });
        authController = createAuthController({ authService, authConfig });
        authLoadSession = loadSession({ sessionsRepository, cookieSecure: authConfig.cookieSecure });
        authSameOrigin = requireSameOrigin(authConfig.appOrigin);
        if (apiKeysRepository && apiKeyPepper) {
            accountController = createAccountController({ apiKeysService: createApiKeysService({ apiKeysRepository, pepper: apiKeyPepper }) });
        }
    }

    app.disable("x-powered-by");
    app.use(securityHeaders()); // before everything else, so even errors carry the headers
    app.use(cacheControl({ maxAge: cacheMaxAge }));
    // CORS goes first so that a page from another origin can also read the shield's 429 and its Retry-After
    app.use(["/api/v1", "/health", "/openapi.json"], readOnlyCors()); // /auth and /account get no CORS on purpose (cookies; no-store comes from cacheControl)
    app.use(ipShield); // every route, before cookies, the key lookup and the body: whoever passes the limit costs almost nothing
    app.use(["/auth", "/account"], cookieParser()); // no secret: no signed cookies, session ids are looked up by hash
    app.set("json spaces", 2);
    app.use(express.json({ limit: "100kb" }));
    app.use(express.urlencoded({ extended: false }));

    // built once, here: the routes only serve it
    const openApiDocument = buildOpenApiDocument({ version: "v1" });

    app.use(createRouter({
        openApiDocument,
        cacheMaxAge,
        chaptersController,
        volumesController,
        arcsController,
        charactersController,
        devilFruitsController,
        organizationsController,
        searchController,
        healthController,
        debugIp,
        trustProxy,
        authAvailable,
        authUnavailable,
        authController,
        accountController,
        loadSession: authLoadSession,
        requireSameOrigin: authSameOrigin,
        authRateLimit: authLimit,
        accountRateLimit: accountLimit,
        identityRateLimit: [keyLimit, anonymousLimit],
        apiKeyAuth: apiKeyAuth({ apiKeysRepository, pepper: apiKeyPepper, now }),
        requireAdmin,
        upload: createUpload({ maxBytes: uploadMaxBytes }),
    }));

    // /account page: after the /account router (which answers 503 when login is not available).
    // cacheControl:false so the app-wide `no-store` applies; no directory listing, no redirect to /account/
    const accountPage = express.Router();
    accountPage.use(express.static(accountDir, { index: false, redirect: false, cacheControl: false }));
    accountPage.get("/", (req, res) => res.sendFile(path.join(accountDir, "index.html"), { cacheControl: false }));
    app.use("/account", accountPage);

    // /docs page, same way: static files plus GET /docs (no redirect). Swagger UI's own files go under /docs/assets
    // through a middleware that only knows the two names above (no directory listing, no source maps, no other file)
    const docsAssets = (req, res, next) => {
        const name = req.path.slice(1);
        if ((req.method !== "GET" && req.method !== "HEAD") || !SWAGGER_UI_FILES.has(name)) return next();
        res.set("Cache-Control", STATIC_ASSET_CACHE);
        res.sendFile(path.join(swaggerUiDir, name), { cacheControl: false });
    };
    const docsPage = express.Router();
    docsPage.use(express.static(docsDir, { index: false, redirect: false, cacheControl: false }));
    docsPage.get("/", (req, res) => res.sendFile(path.join(docsDir, "index.html"), { cacheControl: false }));
    app.use("/docs/assets", docsAssets);
    app.use("/docs", docsPage);

    // Favicon: the SVG one is linked from /docs and /account; browsers also ask for /favicon.ico by themselves,
    // so it answers 204 (no icon, no 404 in the logs) with the same cache. Not documented in OpenAPI (not part of the API).
    app.get("/favicon.svg", (req, res) => {
        res.set("Cache-Control", STATIC_ASSET_CACHE);
        res.sendFile(faviconFile, { cacheControl: false });
    });
    app.get("/favicon.ico", (req, res) => {
        res.set("Cache-Control", STATIC_ASSET_CACHE);
        res.status(204).end();
    });

    app.use(notFound);
    app.use(errorHandler);
    return app;
}
