import express from "express";
import { createChaptersService } from "./services/chapters.service.js";
import { createVolumesService } from "./services/volumes.service.js";
import { createChaptersController } from "./controllers/chapters.controller.js";
import { createVolumesController } from "./controllers/volumes.controller.js";
import { createRouter } from "./routes/index.js";
import { requireApiKey } from "./middlewares/auth.js";
import { createUpload } from "./middlewares/upload.js";
import { errorHandler, notFound } from "./middlewares/errorHandler.js";

// Builds the Express app from its dependencies (no listen, no env access): easy to test.
export function createApp({ chaptersRepository, imageService, apiKey, uploadMaxBytes = 5 * 1024 * 1024, coverWidth = 600 }) {
    const app = express();

    const chaptersService = createChaptersService({ chaptersRepository, imageService, coverWidth });
    const chaptersController = createChaptersController({ chaptersService });
    const volumesService = createVolumesService({ chaptersRepository, coverWidth });
    const volumesController = createVolumesController({ volumesService });

    app.disable("x-powered-by");
    app.set("json spaces", 2);
    app.use(express.json({ limit: "100kb" }));
    app.use(express.urlencoded({ extended: false }));

    app.use(createRouter({
        chaptersController,
        volumesController,
        requireApiKey: requireApiKey(apiKey),
        upload: createUpload({ maxBytes: uploadMaxBytes }),
    }));

    app.use(notFound);
    app.use(errorHandler);
    return app;
}
