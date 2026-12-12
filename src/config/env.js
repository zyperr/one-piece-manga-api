import path from "path";
import { fileURLToPath } from "url";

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
