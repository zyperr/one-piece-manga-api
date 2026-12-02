import { config } from "./config/env.js";
import { createApp } from "./app.js";
import { createChaptersRepository } from "./repositories/chapters.repository.js";
import { uploadVolumeCover } from "./services/images.service.js";
import { isCloudinaryConfigured } from "./config/cloudinary.js";

// Composition root: the only place where the real dependencies are wired together
const app = createApp({
    chaptersRepository: createChaptersRepository(config.dataFile),
    imageService: { uploadVolumeCover },
    apiKey: config.apiKey,
    uploadMaxBytes: config.uploadMaxBytes,
    coverWidth: config.coverWidth,
});

if (!config.apiKey) {
    console.warn("API_KEY is not set: POST /api/chapters will answer 503 until you configure it.");
}
if (!isCloudinaryConfigured()) {
    console.warn("Cloudinary is not configured: uploading covers will answer 503.");
}

app.listen(config.port, () => {
    console.log(`One Piece API listening on http://localhost:${config.port}`);
});
