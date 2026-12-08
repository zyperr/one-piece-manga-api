// Gives every Devil Fruit its image (and the images of its transformation forms): reads the files that
// `pnpm scrap:fruits` found, looks them up through the wiki's official API and uploads them to Cloudinary.
// It saves Image and Forms in data/data.json.
//
//   pnpm images:fruits --dry-run    lists how many images and how many MB, uploads nothing
//   pnpm images:fruits              uploads the fruits that have no Image yet
//   pnpm images:fruits --replace    uploads again even if the fruit already has an Image
//   pnpm images:fruits --wiki-urls  uploads nothing: saves the URLs of the wiki images
//
// Run order: scrap:fruits -> images:fruits -> db:migrate -> db:seed
import path from "path";
import { config } from "../config/env.js";
import { isCloudinaryConfigured } from "../config/cloudinary.js";
import { uploadImage } from "../services/images.service.js";
import { USER_AGENT } from "./scrap/fetchVolumesHtml.js";
import { readDocument, writeDocument, runMain } from "./lib/dataDocument.js";
import { processFruitImages, parseFruitImageArgs } from "./fruitImagesCore.js";

// Cloudinary downloads the image by itself; if the wiki's CDN refuses it, we download it and upload the bytes
async function uploadFromUrl(url, options) {
    try {
        return await uploadImage(url, options);
    } catch {
        const response = await fetch(url, { headers: { "user-agent": USER_AGENT } });
        if (!response.ok) throw new Error(`could not download the image (HTTP ${response.status})`);
        return uploadImage(Buffer.from(await response.arrayBuffer()), options);
    }
}

async function main() {
    const args = parseFruitImageArgs(process.argv.slice(2));
    if (!args.dryRun && !args.wikiUrls && !isCloudinaryConfigured()) {
        throw new Error("Cloudinary is not configured. Set CLOUDINARY_URL (or the CLOUDINARY_* variables) in .env");
    }
    const document = await readDocument();
    if (!Array.isArray(document.DevilFruits) || document.DevilFruits.length === 0) {
        throw new Error("No DevilFruits in data/data.json: run pnpm scrap:fruits first");
    }

    const summary = await processFruitImages(document, {
        ...args,
        uploadImage: uploadFromUrl,
        folder: config.cloudinary.fruitsFolder,
        save: writeDocument,
    });
    if (args.dryRun) return console.log("Dry run: nothing was uploaded or saved");

    console.log(`\nImages saved: ${summary.uploaded} | failed fruits: ${summary.failed.length > 0 ? summary.failed.join(", ") : "none"}`);
    if (summary.failed.length > 0) process.exitCode = 1;
}

// only run when executed directly (not when imported by the tests)
if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
    runMain(main);
}
