import path from "node:path";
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
import { httpError } from "./utils/httpError.js";

// The static /account page (HTML, JS and CSS written by hand, no build step)
const accountDir = fileURLToPath(new URL("../public/account", import.meta.url));

// Builds the Express app from its dependencies (no listen, no env access): easy to test.
export function createApp({ chaptersRepository, volumesRepository, arcsRepository, charactersRepository, devilFruitsRepository, organizationsRepository, imageService, uploadMaxBytes = 5 * 1024 * 1024, coverWidth = 600, cacheMaxAge = 300, healthCheck = async () => {}, healthDatabase = "json", healthTimeoutMs = 2000, authConfig, usersRepository, sessionsRepository, apiKeysRepository, githubClient, now = () => new Date() }) {
    const app = express();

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

    const healthController = createHealthController({ healthCheck, database: healthDatabase, timeoutMs: healthTimeoutMs });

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
    app.use(["/api/v1", "/health"], readOnlyCors()); // /auth and /account get no CORS on purpose (cookies; no-store comes from cacheControl)
    app.use(["/auth", "/account"], cookieParser()); // no secret: no signed cookies, session ids are looked up by hash
    app.set("json spaces", 2);
    app.use(express.json({ limit: "100kb" }));
    app.use(express.urlencoded({ extended: false }));

    app.use(createRouter({
        chaptersController,
        volumesController,
        arcsController,
        charactersController,
        devilFruitsController,
        organizationsController,
        searchController,
        healthController,
        authAvailable,
        authUnavailable,
        authController,
        accountController,
        loadSession: authLoadSession,
        requireSameOrigin: authSameOrigin,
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

    app.use(notFound);
    app.use(errorHandler);
    return app;
}
