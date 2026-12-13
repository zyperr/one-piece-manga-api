import { createClient } from "redis";
import { config, checkProductionConfig, listenMessage } from "./config/env.js";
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
import { createApiKeysRepository as createPgApiKeysRepository } from "./repositories/postgres/apiKeys.repository.js";
import { createGithubClient } from "./services/github.client.js";
import { uploadVolumeCover } from "./services/images.service.js";
import { isCloudinaryConfigured } from "./config/cloudinary.js";
import { createMemoryStore } from "./rateLimit/memoryStore.js";
import { createRedisStore } from "./rateLimit/redisStore.js";
import { createFallbackStore } from "./rateLimit/fallbackStore.js";
import { createShutdown, registerShutdown } from "./utils/shutdown.js";
import { startSessionCleanup } from "./utils/sessionCleanup.js";

// Things to close on shutdown (pool, Redis client, timers), filled by the builders below
const closers = [];

const REDIS_CONNECT_TIMEOUT_MS = 2000;
const REDIS_MAX_RECONNECT_WAIT_MS = 5000;
const REDIS_ERROR_LOG_EVERY_MS = 60_000;

// Counters of the identity layer: Redis when REDIS_URL is set, with the in-memory store as the fallback.
// The server never waits for Redis: if it is down at the start it begins in memory mode and the client keeps retrying.
function buildRateLimitStore() {
    const fallback = createMemoryStore();
    const { redisUrl, redisTimeoutMs } = config.rateLimit;
    if (!redisUrl) {
        console.warn("REDIS_URL is not set: the per-key and per-IP rate limit is kept in memory (per process).");
        return createFallbackStore({ fallback });
    }
    const client = createClient({
        url: redisUrl,
        // commands fail at once while it is disconnected (no waiting queue): the fallback answers instead
        disableOfflineQueue: true,
        socket: {
            connectTimeout: REDIS_CONNECT_TIMEOUT_MS,
            reconnectStrategy: (retries) => Math.min(100 * 2 ** retries, REDIS_MAX_RECONNECT_WAIT_MS),
        },
    });
    // fixed message, at most once a minute: the error text could carry the URL (and its password)
    let lastErrorLogAt = -Infinity;
    client.on("error", () => {
        if (Date.now() - lastErrorLogAt < REDIS_ERROR_LOG_EVERY_MS) return;
        lastErrorLogAt = Date.now();
        console.warn("Redis client error: reconnecting (the rate limit uses memory meanwhile)");
    });
    // close() waits for pending commands; if the client never connected it throws, so destroy it instead
    closers.push(async () => {
        try {
            await client.close();
        } catch {
            client.destroy();
        }
    });
    client.connect().catch(() => console.warn("Redis connection could not be started: the rate limit uses memory"));
    // isReady: the client is connected right now (false while it connects or reconnects), so /health does not wait for a request to notice
    return createFallbackStore({ primary: createRedisStore({ client, timeoutMs: redisTimeoutMs }), fallback, isPrimaryReady: () => client.isReady });
}

function buildRepositories() {
    if (config.databaseUrl) {
        const db = createDb(config.databaseUrl);
        closers.push(() => db.destroy()); // ends the pg pool
        return {
            chaptersRepository: createPgChaptersRepository(db),
            volumesRepository: createPgVolumesRepository(db),
            arcsRepository: createPgArcsRepository(db),
            charactersRepository: createPgCharactersRepository(db),
            devilFruitsRepository: createPgDevilFruitsRepository(db),
            organizationsRepository: createPgOrganizationsRepository(db),
            usersRepository: createPgUsersRepository(db),
            sessionsRepository: createPgSessionsRepository(db),
            apiKeysRepository: createPgApiKeysRepository(db),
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

// Production refuses to start with a config that would run badly or unsafely (only variable names are printed)
const production = checkProductionConfig(config, process.env);
for (const warning of production.warnings) console.warn(`Production warning: ${warning}`);
if (production.errors.length > 0) {
    for (const error of production.errors) console.error(`Production config error: ${error}`);
    console.error("The server will not start.");
    process.exit(1);
}

// With a database the API keys need their pepper: refuse to start without it (the value is never printed)
const MIN_PEPPER_LENGTH = 32;
if (config.databaseUrl && config.auth.apiKeyPepper.length < MIN_PEPPER_LENGTH) {
    console.error(`API_KEY_PEPPER is missing or shorter than ${MIN_PEPPER_LENGTH} characters: set it in .env (see .env.example). The server will not start.`);
    process.exit(1);
}

const repositories = buildRepositories();

// Roles follow ADMIN_GITHUB_IDS: someone removed from the list loses the admin role (and so do their keys) on restart.
// If it cannot run, stop: a stale admin role must not stay active.
if (repositories.usersRepository) {
    try {
        const changed = await repositories.usersRepository.syncRoles(config.auth.adminGithubIds);
        console.log(`User roles synchronized with ADMIN_GITHUB_IDS: ${changed} changed`);
    } catch (err) {
        // only the error code: the message could carry connection details
        console.error(`Could not synchronize user roles (is migration 006 applied?)${err.code ? ` [${err.code}]` : ""}. The server will not start.`);
        process.exit(1);
    }
}

// Composition root: the only place where the real dependencies are wired together
const app = createApp({
    ...repositories,
    imageService: { uploadVolumeCover },
    authConfig: config.auth,
    githubClient: createGithubClient({
        clientId: config.auth.githubClientId,
        clientSecret: config.auth.githubClientSecret,
        callbackUrl: config.auth.githubCallbackUrl,
    }),
    uploadMaxBytes: config.uploadMaxBytes,
    coverWidth: config.coverWidth,
    cacheMaxAge: config.cacheMaxAge,
    trustProxy: config.trustProxy,
    debugIp: config.debugIp,
    rateLimitStore: buildRateLimitStore(),
    rateLimits: {
        windowSeconds: config.rateLimit.windowSeconds,
        anonymous: config.rateLimit.anonymous,
        apiKey: config.rateLimit.apiKey,
        ip: config.rateLimit.ip,
        auth: config.rateLimit.auth,
        healthCacheSeconds: config.rateLimit.healthCacheSeconds,
    },
});

if (!config.databaseUrl) {
    console.warn("API keys need PostgreSQL: without it every request with an x-api-key header answers 503 and POST /api/v1/chapters is closed.");
}
if (!config.databaseUrl || !config.auth.enabled) {
    console.warn("GitHub login is not available (needs PostgreSQL and the GitHub settings): /auth and /account will answer 503.");
}
if (!isCloudinaryConfigured()) {
    console.warn("Cloudinary is not configured: uploading covers will answer 503.");
}

// Expired sessions pile up in Postgres otherwise (the JSON mode has no sessions). unshift: the timer stops before the pool closes
if (repositories.sessionsRepository) {
    closers.unshift(startSessionCleanup({ sessionsRepository: repositories.sessionsRepository }));
}

// No host: listens on every interface (Render needs it; a loopback-only bind would not be reachable)
const server = app.listen(config.port, () => {
    console.log(listenMessage(config));
});
registerShutdown(createShutdown({ server, closers }));
