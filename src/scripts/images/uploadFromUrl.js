// Shared by the image scripts. Cloudinary downloads the image by itself; if the wiki's CDN refuses it,
// we download it and upload the bytes.
import { uploadImage } from "../../services/images.service.js";
import { USER_AGENT } from "../scrap/fetchVolumesHtml.js";

export async function uploadFromUrl(url, options) {
    try {
        return await uploadImage(url, options);
    } catch {
        const response = await fetch(url, { headers: { "user-agent": USER_AGENT } });
        if (!response.ok) throw new Error(`could not download the image (HTTP ${response.status})`);
        return uploadImage(Buffer.from(await response.arrayBuffer()), options);
    }
}
