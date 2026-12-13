import path from "path";
import { fileURLToPath } from "url";
import { RATE_LIMIT_DEFAULTS } from "../rateLimit/slidingWindow.js";

// Loads ./.env when it exists (built into Node >= 20.12, no extra dependency)
try {
    process.loadEnvFile();
} catch {
    // no .env file: rely on the real environment variables
}

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

// Parses ADMIN_GITHUB_IDS ("1, 2"): only positive integers are kept; anything else is ignored with a warning
export function parseAdminGithubIds(raw = "") {
    const ids = [];
    for (const part of raw.split(",").map((item) => item.trim()).filter(Boolean)) {
        if (!/^\d+$/.test(part) || !Number.isSafeInteger(Number(part)) || Number(part) <= 0) {
            console.warn("ADMIN_GITHUB_IDS: a non-numeric value was ignored");
            continue;
        }
        ids.push(Number(part));
    }
    return ids;
}

// GitHub login and API key settings, read from an env-like object (pure: easy to test). The secret never leaves this object.
export function buildAuthConfig(env) {
    const githubClientId = env.GITHUB_CLIENT_ID || "";
    const githubClientSecret = env.GITHUB_CLIENT_SECRET || "";
    const githubCallbackUrl = env.GITHUB_CALLBACK_URL || "";
    const appOrigin = (env.APP_ORIGIN || "").trim().replace(/\/+$/, "");
    const days = Number(env.SESSION_TTL_DAYS);
    return {
        githubClientId,
        githubClientSecret,
        githubCallbackUrl,
        appOrigin,
        adminGithubIds: parseAdminGithubIds(env.ADMIN_GITHUB_IDS),
        // Secret of the HMAC that hashes the API keys (never logged; server.js checks it before starting)
        apiKeyPepper: env.API_KEY_PEPPER || "",
        sessionTtlDays: env.SESSION_TTL_DAYS && Number.isInteger(days) && days > 0 ? days : 7,
        cookieSecure: appOrigin.startsWith("https://"),
        enabled: Boolean(githubClientId && githubClientSecret && githubCallbackUrl && appOrigin),
    };
}

// Positive integer from an env value; anything else falls back to the default (the warning never prints the value)
function positiveIntegerOr(raw, fallback, name) {
    if (raw === undefined || raw === "") return fallback;
    const value = Number(raw);
    if (!/^\d+$/.test(String(raw).trim()) || !Number.isSafeInteger(value) || value <= 0) {
        console.warn(`${name} must be a positive integer: using the default (${fallback})`);
        return fallback;
    }
    return value;
}

// Rate limit settings, read from an env-like object (pure: easy to test)
export function buildRateLimitConfig(env) {
    const defaults = RATE_LIMIT_DEFAULTS;
    return {
        windowSeconds: positiveIntegerOr(env.RATE_LIMIT_WINDOW_SECONDS, defaults.windowSeconds, "RATE_LIMIT_WINDOW_SECONDS"),
        anonymous: positiveIntegerOr(env.RATE_LIMIT_ANONYMOUS, defaults.anonymous, "RATE_LIMIT_ANONYMOUS"),
        apiKey: positiveIntegerOr(env.RATE_LIMIT_API_KEY, defaults.apiKey, "RATE_LIMIT_API_KEY"),
        ip: positiveIntegerOr(env.RATE_LIMIT_IP, defaults.ip, "RATE_LIMIT_IP"),
        auth: positiveIntegerOr(env.RATE_LIMIT_AUTH, defaults.auth, "RATE_LIMIT_AUTH"),
        // Optional; may hold a password, so it is never logged
        redisUrl: env.REDIS_URL || "",
        redisTimeoutMs: defaults.redisTimeoutMs,
        healthCacheSeconds: defaults.healthCacheSeconds,
    };
}

// TRUST_PROXY: how many proxies sit in front of the server. Only an integer >= 1 is accepted; never `true`
// (that would trust any number of proxies and let clients fake their IP with X-Forwarded-For).
export function parseTrustProxy(raw) {
    if (raw === undefined || raw === "") return false;
    const value = Number(raw);
    if (!/^\d+$/.test(String(raw).trim()) || !Number.isSafeInteger(value) || value < 1) {
        console.warn("TRUST_PROXY must be an integer >= 1 (the exact number of proxies): ignored, the direct IP is used");
        return false;
    }
    return value;
}

// Startup checks for NODE_ENV=production, from the parsed config and the raw env (pure: easy to test).
// Returns { errors, warnings } as lists of messages. Errors stop the start; warnings are only logged.
// The messages name variables, never their values.
export function checkProductionConfig(config, env) {
    const errors = [];
    const warnings = [];
    if (env.NODE_ENV !== "production") return { errors, warnings };

    if (config.auth.enabled && !config.auth.appOrigin.startsWith("https://")) errors.push("APP_ORIGIN must start with https:// in production (the login cookies must be Secure)");
    if (!config.databaseUrl) errors.push("DATABASE_URL is required in production");
    if (!config.rateLimit.redisUrl) warnings.push("REDIS_URL is not set: the rate limit is kept in memory (per process)");
    if (config.trustProxy === false) warnings.push("TRUST_PROXY is not set (or invalid): every client will look like the proxy's IP to the rate limit");
    if (env.DATABASE_MIGRATION_URL) warnings.push("DATABASE_MIGRATION_URL is set: the web service should not hold the credentials of the database owner (migrate from CI)");
    return { errors, warnings };
}

// First log line once the server listens: the port, and the public origin when there is one (never "localhost" then)
export function listenMessage(config) {
    const where = config.auth.appOrigin || `http://localhost:${config.port}`;
    return `One Piece API listening on port ${config.port} (${where})`;
}

// DEBUG_IP: only the exact value "1" turns the temporary diagnostic route on (pure: easy to test)
export const parseDebugIp = (raw) => raw === "1";

export const config = {
    rootDir,
    port: Number(process.env.PORT) || 8080,
    databaseUrl: process.env.DATABASE_URL || "",
    // Used by db:migrate and db:seed (user with DDL permissions); falls back to DATABASE_URL
    databaseMigrationUrl: process.env.DATABASE_MIGRATION_URL || process.env.DATABASE_URL || "",
    dataFile: path.join(rootDir, "data", "data.json"),
    // Width (px) of the covers that the API delivers; the full size is in CoverOriginal
    coverWidth: Number(process.env.COVER_WIDTH) || 600,
    // Seconds that clients and shared caches may reuse GET answers of /api/v1/v1
    cacheMaxAge: process.env.CACHE_MAX_AGE && Number.isInteger(Number(process.env.CACHE_MAX_AGE)) && Number(process.env.CACHE_MAX_AGE) >= 0 ? Number(process.env.CACHE_MAX_AGE) : 300,
    uploadMaxBytes: Number(process.env.UPLOAD_MAX_BYTES) || 5 * 1024 * 1024,
    auth: buildAuthConfig(process.env),
    rateLimit: buildRateLimitConfig(process.env),
    trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
    // Temporary GET /debug/ip (admin key) to measure TRUST_PROXY
    debugIp: parseDebugIp(process.env.DEBUG_IP),
    cloudinary: {
        // Either CLOUDINARY_URL (cloudinary://key:secret@cloud) or the three variables below
        url: process.env.CLOUDINARY_URL || "",
        cloudName: process.env.CLOUDINARY_CLOUD_NAME || "",
        apiKey: process.env.CLOUDINARY_API_KEY || "",
        apiSecret: process.env.CLOUDINARY_API_SECRET || "",
        folder: process.env.CLOUDINARY_FOLDER || "one-piece-manga-api/volumes",
        // Devil Fruit images (pnpm images:fruits)
        fruitsFolder: process.env.CLOUDINARY_FRUITS_FOLDER || "one-piece-manga-api/devil-fruits",
        // Crew and organization images (pnpm images:organizations)
        organizationsFolder: process.env.CLOUDINARY_ORGANIZATIONS_FOLDER || "one-piece-manga-api/organizations",
    },
};
