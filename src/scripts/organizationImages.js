// Gives every crew and organization its image (and its other images, e.g. the former Jolly Roger): reads the files
// that `pnpm scrap:organizations` found, looks them up through the wiki's official API and uploads them to
// Cloudinary. It saves Image and OtherImages in data/data.json.
//
//   pnpm images:organizations --dry-run    lists how many images and how many MB, uploads nothing
//   pnpm images:organizations              uploads the groups that have no Image yet
//   pnpm images:organizations --replace    uploads again even if the group already has an Image
//   pnpm images:organizations --wiki-urls  uploads nothing: saves the URLs of the wiki images
//
// Run order: scrap:organizations -> images:organizations -> db:migrate -> db:seed
import path from "path";
import { config } from "../config/env.js";
import { isCloudinaryConfigured } from "../config/cloudinary.js";
import { uploadFromUrl } from "./images/uploadFromUrl.js";
import { readDocument, writeDocument, runMain } from "./lib/dataDocument.js";
import { parseImageArgs } from "./images/collectionImagesCore.js";
import { processOrganizationImages } from "./images/organizationImagesCore.js";

async function main() {
    const args = parseImageArgs(process.argv.slice(2));
    if (!args.dryRun && !args.wikiUrls && !isCloudinaryConfigured()) {
        throw new Error("Cloudinary is not configured. Set CLOUDINARY_URL (or the CLOUDINARY_* variables) in .env");
    }
    const document = await readDocument();
    if (!Array.isArray(document.Organizations) || document.Organizations.length === 0) {
        throw new Error("No Organizations in data/data.json: run pnpm scrap:organizations first");
    }

    const summary = await processOrganizationImages(document, {
        ...args,
        uploadImage: uploadFromUrl,
        folder: config.cloudinary.organizationsFolder,
        save: writeDocument,
    });
    if (args.dryRun) return console.log("Dry run: nothing was uploaded or saved");

    console.log(`\nImages saved: ${summary.uploaded} | failed groups: ${summary.failed.length > 0 ? summary.failed.join(", ") : "none"}`);
    if (summary.failed.length > 0) process.exitCode = 1;
}

// only run when executed directly (not when imported by the tests)
if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
    runMain(main);
}
