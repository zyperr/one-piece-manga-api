import { v2 as cloudinary } from "cloudinary";
import { config } from "./env.js";
import { httpError } from "../utils/httpError.js";

const { url, cloudName, apiKey, apiSecret } = config.cloudinary;

export function isCloudinaryConfigured() {
    return Boolean(url || (cloudName && apiKey && apiSecret));
}

let configured = false;

// Returns the SDK ready to use, or throws a 503 if the credentials are missing
export function getCloudinary() {
    if (!isCloudinaryConfigured()) {
        throw httpError(503, "Image storage is not configured");
    }
    if (configured) {
        return cloudinary;
    }
    // With CLOUDINARY_URL the SDK reads the credentials by itself
    if (!url) {
        cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret });
    }
    cloudinary.config({ secure: true });
    configured = true;
    return cloudinary;
}
