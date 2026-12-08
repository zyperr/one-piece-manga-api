import { getCloudinary } from "../config/cloudinary.js";
import { config } from "../config/env.js";
import { httpError } from "../utils/httpError.js";

export const coverPublicId = (volume) => `volume-${volume}`;

// Uploads an image to Cloudinary and returns its public URL.
// `source` is a Buffer (HTTP upload), a file path or a remote URL (scripts).
export async function uploadImage(source, { folder, publicId, overwrite = true }) {
    const cloudinary = getCloudinary();
    const options = {
        folder,
        public_id: publicId,
        resource_type: "image",
        overwrite,
        invalidate: overwrite, // refresh the CDN cache when an image is replaced
    };
    try {
        const result = Buffer.isBuffer(source)
            ? await new Promise((resolve, reject) => {
                cloudinary.uploader.upload_stream(options, (err, res) => (err ? reject(err) : resolve(res))).end(source);
            })
            : await cloudinary.uploader.upload(source, options);
        return { url: result.secure_url, publicId: result.public_id };
    } catch (err) {
        console.error("Cloudinary upload failed:", err?.message ?? err);
        throw httpError(502, "Image upload failed");
    }
}

// Uploads the cover of a volume to Cloudinary and returns its public URL.
export const uploadVolumeCover = (source, volume, { overwrite = true } = {}) =>
    uploadImage(source, { folder: config.cloudinary.folder, publicId: coverPublicId(volume), overwrite });
