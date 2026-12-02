import { getCloudinary } from "../config/cloudinary.js";
import { config } from "../config/env.js";
import { httpError } from "../utils/httpError.js";

export const coverPublicId = (volume) => `volume-${volume}`;

// Uploads the cover of a volume to Cloudinary and returns its public URL.
// `source` is a Buffer (HTTP upload) or a file path (migration script).
export async function uploadVolumeCover(source, volume, { overwrite = true } = {}) {
    const cloudinary = getCloudinary();
    const options = {
        folder: config.cloudinary.folder,
        public_id: coverPublicId(volume),
        resource_type: "image",
        overwrite,
        invalidate: overwrite, // refresh the CDN cache when a cover is replaced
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
