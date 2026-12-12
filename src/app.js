import express from "express";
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
import { createSearchController } from "./controllers/search.controller.js";
import { createHealthController } from "./controllers/health.controller.js";
import { createRouter } from "./routes/index.js";
import { requireApiKey } from "./middlewares/auth.js";
import { createUpload } from "./middlewares/upload.js";
import { errorHandler, notFound } from "./middlewares/errorHandler.js";
import { securityHeaders, readOnlyCors } from "./middlewares/security.js";
import { cacheControl } from "./middlewares/cache.js";

// Builds the Express app from its dependencies (no listen, no env access): easy to test.
export function createApp({ chaptersRepository, volumesRepository, arcsRepository, charactersRepository, devilFruitsRepository, organizationsRepository, imageService, apiKey, uploadMaxBytes = 5 * 1024 * 1024, coverWidth = 600, cacheMaxAge = 300, healthCheck = async () => {}, healthDatabase = "json", healthTimeoutMs = 2000 }) {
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

    app.disable("x-powered-by");
    app.use(securityHeaders()); // before everything else, so even errors carry the headers
    app.use(cacheControl({ maxAge: cacheMaxAge }));
    app.use(["/api/v1", "/health"], readOnlyCors());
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
        requireApiKey: requireApiKey(apiKey),
        upload: createUpload({ maxBytes: uploadMaxBytes }),
    }));

    app.use(notFound);
    app.use(errorHandler);
    return app;
}
