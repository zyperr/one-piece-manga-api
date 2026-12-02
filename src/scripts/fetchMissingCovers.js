// Finds the volumes that still have no Cloudinary cover, looks their image up through the wiki's official API,
// uploads it to Cloudinary and updates the "Cover" of their chapters in data/data.json.
//
//   pnpm covers:missing --dry-run          shows what it found, uploads nothing
//   pnpm covers:missing                    uploads and updates data/data.json
//   pnpm covers:missing --volumes 19,44    only those volumes
//   pnpm covers:missing --volumes 110 --replace
//                                          REPLACES the Cloudinary image of those volumes (e.g. a wrong picture)
//   pnpm covers:missing --all --replace    REPLACES the image of EVERY volume with the original file of the wiki
//
// Without --replace existing Cloudinary images are never overwritten, so it can be run again safely.
import { readFile } from "fs/promises";
import path from "path";
import { config } from "../config/env.js";
import { writeJsonAtomic } from "../utils/fs.js";
import { isCloudinaryConfigured } from "../config/cloudinary.js";
import { uploadVolumeCover } from "../services/images.service.js";
import { USER_AGENT } from "./scrap/fetchVolumesHtml.js";
import { applyCovers } from "./migrateImagesToCloudinary.js";
import { volumesWithoutCloudCover, fetchCoverInfo, parseCoverArgs } from "./wikiCovers.js";

const CONCURRENCY = 3;

const megabytes = (bytes) => (bytes / 1024 / 1024).toFixed(1);

// Cloudinary downloads the image by itself; if the wiki's CDN refuses it, we download it and upload the bytes
async function uploadFromUrl(url, volume, overwrite) {
    try {
        return await uploadVolumeCover(url, volume, { overwrite });
    } catch {
        const response = await fetch(url, { headers: { "user-agent": USER_AGENT } });
        if (!response.ok) throw new Error(`could not download the image (HTTP ${response.status})`);
        return uploadVolumeCover(Buffer.from(await response.arrayBuffer()), volume, { overwrite });
    }
}

async function main() {
    const { dryRun, replace, all, volumes: only } = parseCoverArgs(process.argv.slice(2));
    if (replace && !all && !only?.length) {
        console.error("--replace needs the volumes to replace (--volumes 110) or --all");
        process.exit(1);
    }
    if (all && !replace) {
        console.error("--all only makes sense with --replace (without it, the volumes that already have a cover are skipped anyway)");
        process.exit(1);
    }
    if (!dryRun && !isCloudinaryConfigured()) {
        console.error("Cloudinary is not configured. Set CLOUDINARY_URL (or the CLOUDINARY_* variables) in .env");
        process.exit(1);
    }

    const document = JSON.parse(await readFile(config.dataFile, "utf-8"));
    const everyVolume = [...new Set(document.Chapters.map((chapter) => chapter.Volume))].sort((a, b) => a - b);
    let pending = replace ? (all ? everyVolume : only) : volumesWithoutCloudCover(document);
    if (only && !replace) pending = pending.filter((volume) => only.includes(volume));
    if (pending.length === 0) {
        console.log("Every volume already has a Cloudinary cover");
        return;
    }
    console.log(replace
        ? `Volumes whose Cloudinary cover will be REPLACED: ${pending.join(", ")}`
        : `Volumes without a Cloudinary cover: ${pending.join(", ")}`);

    const found = await fetchCoverInfo(pending);
    const notFound = pending.filter((volume) => !found.has(volume));
    if (notFound.length) console.log(`Not found in the wiki: ${notFound.join(", ")}`);

    const urlByVolume = new Map();
    const failed = [];
    const queue = [...found].sort((a, b) => a[0] - b[0]);
    const totalMb = queue.reduce((sum, [, info]) => sum + info.size / 1024 / 1024, 0);
    console.log(`${queue.length} images, ${totalMb.toFixed(0)} MB in total`);

    async function worker() {
        while (queue.length > 0) {
            const [volume, info] = queue.shift();
            const description = `volume ${volume} (${info.width}x${info.height}, ${megabytes(info.size)} MB)`;
            if (dryRun) {
                console.log(`  would ${replace ? "replace with" : "upload"} ${description}\n    ${info.url}`);
                continue;
            }
            try {
                const { url } = await uploadFromUrl(info.url, volume, replace);
                urlByVolume.set(volume, url);
                console.log(`  ok ${description}`);
            } catch (err) {
                failed.push(volume);
                console.error(`  FAILED ${description}: ${err.message}`);
            }
        }
    }
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    if (dryRun) return;

    const updated = applyCovers(document.Chapters, urlByVolume);
    await writeJsonAtomic(config.dataFile, document);
    console.log(`\nUploaded: ${urlByVolume.size}/${found.size} | chapters updated: ${updated} | still without cover: ${volumesWithoutCloudCover(document).length > 0 ? volumesWithoutCloudCover(document).join(", ") : "none"}`);
    if (failed.length) {
        console.error(`Failed volumes: ${failed.sort((a, b) => a - b).join(", ")}. Retry them with: pnpm covers:missing --replace --volumes ${failed.join(",")}`);
        process.exitCode = 1;
    }
}

// only run when executed directly (not when imported by the tests)
if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
    main().catch((err) => {
        console.error("Error happened:", err.message);
        process.exit(1);
    });
}
