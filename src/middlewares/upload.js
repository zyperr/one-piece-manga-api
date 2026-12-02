import multer from "multer";
import { httpError } from "../utils/httpError.js";

const ALLOWED_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"];

// Images stay in memory and go straight to Cloudinary: nothing is written to the server's disk
export function createUpload({ maxBytes }) {
    return multer({
        storage: multer.memoryStorage(),
        limits: { fileSize: maxBytes, files: 1 },
        fileFilter(req, file, cb) {
            if (!ALLOWED_MIME_TYPES.includes(file.mimetype)) {
                return cb(httpError(400, "Image type not allowed (use jpg, png or webp)"));
            }
            cb(null, true);
        },
    });
}
