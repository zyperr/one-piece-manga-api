import path from "path";
import { fileURLToPath } from "url";

// Loads ./.env when it exists (built into Node >= 20.12, no extra dependency)
try {
    process.loadEnvFile();
} catch {
    // no .env file: rely on the real environment variables
}

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export const config = {
    rootDir,
    port: Number(process.env.PORT) || 8080,
    // Secret that protects the write endpoints (sent in the x-api-key header)
    apiKey: process.env.API_KEY || "",
    databaseUrl: process.env.DATABASE_URL || "",
    // Used by db:migrate and db:seed (user with DDL permissions); falls back to DATABASE_URL
    databaseMigrationUrl: process.env.DATABASE_MIGRATION_URL || process.env.DATABASE_URL || "",
    dataFile: path.join(rootDir, "data", "data.json"),
    // Width (px) of the covers that the API delivers; the full size is in CoverOriginal
    coverWidth: Number(process.env.COVER_WIDTH) || 600,
    // Seconds that clients and shared caches may reuse GET answers of /api/v1/v1
    cacheMaxAge: process.env.CACHE_MAX_AGE && Number.isInteger(Number(process.env.CACHE_MAX_AGE)) && Number(process.env.CACHE_MAX_AGE) >= 0 ? Number(process.env.CACHE_MAX_AGE) : 300,
    uploadMaxBytes: Number(process.env.UPLOAD_MAX_BYTES) || 5 * 1024 * 1024,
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
