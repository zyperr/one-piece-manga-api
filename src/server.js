import { config } from "./config/env.js";
import { createApp } from "./app.js";
import { createJsonHealthCheck } from "./repositories/health.js";
import { createPgHealthCheck } from "./repositories/postgres/health.js";
import { createDb } from "./db/connection.js";
import { createJsonStore } from "./repositories/jsonStore.js";
import { createChaptersRepository } from "./repositories/chapters.repository.js";
import { createVolumesRepository } from "./repositories/volumes.repository.js";
import { createArcsRepository } from "./repositories/arcs.repository.js";
import { createCharactersRepository } from "./repositories/characters.repository.js";
import { createDevilFruitsRepository } from "./repositories/devilFruits.repository.js";
import { createOrganizationsRepository } from "./repositories/organizations.repository.js";
import { createChaptersRepository as createPgChaptersRepository } from "./repositories/postgres/chapters.repository.js";
import { createVolumesRepository as createPgVolumesRepository } from "./repositories/postgres/volumes.repository.js";
import { createArcsRepository as createPgArcsRepository } from "./repositories/postgres/arcs.repository.js";
import { createCharactersRepository as createPgCharactersRepository } from "./repositories/postgres/characters.repository.js";
import { createDevilFruitsRepository as createPgDevilFruitsRepository } from "./repositories/postgres/devilFruits.repository.js";
import { createOrganizationsRepository as createPgOrganizationsRepository } from "./repositories/postgres/organizations.repository.js";
import { createUsersRepository as createPgUsersRepository } from "./repositories/postgres/users.repository.js";
import { createSessionsRepository as createPgSessionsRepository } from "./repositories/postgres/sessions.repository.js";
import { createGithubClient } from "./services/github.client.js";
import { uploadVolumeCover } from "./services/images.service.js";
import { isCloudinaryConfigured } from "./config/cloudinary.js";

function buildRepositories() {
    if (config.databaseUrl) {
        const db = createDb(config.databaseUrl);
        return {
            chaptersRepository: createPgChaptersRepository(db),
            volumesRepository: createPgVolumesRepository(db),
            arcsRepository: createPgArcsRepository(db),
            charactersRepository: createPgCharactersRepository(db),
            devilFruitsRepository: createPgDevilFruitsRepository(db),
            organizationsRepository: createPgOrganizationsRepository(db),
            usersRepository: createPgUsersRepository(db),
            sessionsRepository: createPgSessionsRepository(db),
            healthCheck: createPgHealthCheck(db),
            healthDatabase: "postgres",
        };
    }
    console.warn("DATABASE_URL is not set: using data/data.json");
    const store = createJsonStore(config.dataFile);
    return {
        chaptersRepository: createChaptersRepository(store),
        volumesRepository: createVolumesRepository(store),
        arcsRepository: createArcsRepository(store),
        charactersRepository: createCharactersRepository(store),
        devilFruitsRepository: createDevilFruitsRepository(store),
        organizationsRepository: createOrganizationsRepository(store),
        healthCheck: createJsonHealthCheck(store),
        healthDatabase: "json",
    };
}

// Composition root: the only place where the real dependencies are wired together
const app = createApp({
    ...buildRepositories(),
    imageService: { uploadVolumeCover },
    authConfig: config.auth,
    githubClient: createGithubClient({
        clientId: config.auth.githubClientId,
        clientSecret: config.auth.githubClientSecret,
        callbackUrl: config.auth.githubCallbackUrl,
    }),
    apiKey: config.apiKey,
    uploadMaxBytes: config.uploadMaxBytes,
    coverWidth: config.coverWidth,
    cacheMaxAge: config.cacheMaxAge,
});

if (!config.apiKey) {
    console.warn("API_KEY is not set: POST /api/v1/chapters will answer 503 until you configure it.");
}
if (!config.databaseUrl || !config.auth.enabled) {
    console.warn("GitHub login is not available (needs PostgreSQL and the GitHub settings): /auth and /account will answer 503.");
}
if (!isCloudinaryConfigured()) {
    console.warn("Cloudinary is not configured: uploading covers will answer 503.");
}

app.listen(config.port, () => {
    console.log(`One Piece API listening on http://localhost:${config.port}`);
});
