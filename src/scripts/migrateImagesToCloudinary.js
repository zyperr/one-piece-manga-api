// One-off migration: uploads the local covers (public/imgs/Volume N.png) to Cloudinary
// and rewrites the "Cover" field in data/data.json with the Cloudinary URLs.
//
//   pnpm migrate:images                  uploads ./public/imgs
//   pnpm migrate:images --dir some/dir   another folder
//   pnpm migrate:images --dry-run        shows what would happen, uploads nothing
//
// It is safe to run it more than once: existing Cloudinary images are not overwritten.
import { readdir, readFile } from "fs/promises";
import path from "path";
import { config } from "../config/env.js";
import { writeJsonAtomic } from "../utils/fs.js";
import { uploadVolumeCover } from "../services/images.service.js";
import { isCloudinaryConfigured } from "../config/cloudinary.js";

const CONCURRENCY = 3;
const FILE_PATTERN = /^Volume (\d+)\.(png|jpe?g|webp)$/i;

function parseArgs(argv) {
    const args = { dir: path.join(config.rootDir, "public", "imgs"), dryRun: false };
    for (let i = 0; i < argv.length; i++) {
        if (argv[i] === "--dry-run") {
            args.dryRun = true;
            continue;
        }
        if (argv[i] === "--dir") args.dir = path.resolve(argv[++i] ?? "");
    }
    return args;
}

// Applies {volume -> url} to the chapters. Returns the number of chapters updated.
export function applyCovers(chapters, urlByVolume) {
    let updated = 0;
    for (const chapter of chapters) {
        const url = urlByVolume.get(chapter.Volume);
        if (!url || chapter.Cover === url) continue;
        chapter.Cover = url;
        updated++;
    }
    return updated;
}

async function main() {
    const { dir, dryRun } = parseArgs(process.argv.slice(2));

    if (!dryRun && !isCloudinaryConfigured()) {
        console.error("Cloudinary is not configured. Set CLOUDINARY_URL (or the CLOUDINARY_* variables) in .env");
        process.exit(1);
    }

    const files = (await readdir(dir))
        .map((name) => ({ name, match: name.match(FILE_PATTERN) }))
        .filter((f) => f.match)
        .map((f) => ({ name: f.name, volume: parseInt(f.match[1], 10) }))
        .sort((a, b) => a.volume - b.volume);
    console.log(`${files.length} images found in ${dir}${dryRun ? " (dry run)" : ""}`);

    const urlByVolume = new Map();
    const failed = [];
    let next = 0;
    async function worker() {
        while (next < files.length) {
            const file = files[next++];
            if (dryRun) {
                console.log(`  would upload ${file.name} -> volume-${file.volume}`);
                continue;
            }
            try {
                const { url } = await uploadVolumeCover(path.join(dir, file.name), file.volume, { overwrite: false });
                urlByVolume.set(file.volume, url);
                console.log(`  ok ${file.name}`);
            } catch (err) {
                failed.push(file.name);
                console.error(`  FAILED ${file.name}: ${err.message}`);
            }
        }
    }
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));

    if (dryRun) return;

    const document = JSON.parse(await readFile(config.dataFile, "utf-8"));
    const chapters = document.Chapters;
    const updated = applyCovers(chapters, urlByVolume);
    await writeJsonAtomic(config.dataFile, document);

    const withoutCloudCover = chapters.filter((c) => !/^https?:\/\//.test(c.Cover ?? "")).length;
    console.log(`\nUploaded: ${urlByVolume.size}/${files.length} | chapters updated: ${updated} | chapters still without a Cloudinary cover: ${withoutCloudCover}`);
    if (failed.length) {
        console.error(`Failed: ${failed.join(", ")} (run it again to retry them)`);
        process.exitCode = 1;
    }
}

// only run when executed directly (not when imported by the tests)
if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
    main().catch((err) => {
        console.error(err);
        process.exit(1);
    });
}
