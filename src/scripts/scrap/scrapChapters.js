// Completes the chapters of data/data.json with the info of their wiki page: ShortSummary, CoverPageInfo and coverChapter.
// It uses the wiki's official API (one request per chapter, with a pause between them).
//
//   pnpm scrap:chapters                          only the chapters that have no summary yet
//   pnpm scrap:chapters --from 1111 --to 1190    a range of chapters
//   pnpm scrap:chapters --all                    every chapter (slow: ~1200 requests)
//   pnpm scrap:chapters --dry-run                shows which chapters it would fetch
import { readFile } from "fs/promises";
import { launch } from "puppeteer";
import { config } from "../../config/env.js";
import { writeJsonAtomic } from "../../utils/fs.js";
import { fetchChapterHtml } from "./fetchChapterHtml.js";
import { extractChapterInfo } from "./extractChapterInfo.js";
import { parseChapterArgs, chaptersToFetch, applyChapterInfo } from "./chapterInfo.js";

const PAUSE_MS = 300;       // be kind to the wiki
const SAVE_EVERY = 20;      // chapters between two saves, so an interruption does not lose the work
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchWithRetry(chapter) {
    try {
        return await fetchChapterHtml(chapter);
    } catch {
        await sleep(2000);
        return fetchChapterHtml(chapter);
    }
}

async function main() {
    const args = parseChapterArgs(process.argv.slice(2));
    const document = JSON.parse(await readFile(config.dataFile, "utf-8"));
    const pending = chaptersToFetch(document.Chapters, args);
    if (pending.length === 0) {
        console.log("Every chapter already has its summary");
        return;
    }
    console.log(`${pending.length} chapters to fetch: ${pending[0]}${pending.length > 1 ? ` ... ${pending.at(-1)}` : ""}`);
    if (args.dryRun) return;

    // The HTML is read in a headless browser that never visits the wiki: it only gives us a DOM.
    const browser = await launch({ headless: true });
    const infoByChapter = new Map();
    const failed = [];
    let saved = 0;
    const save = async () => {
        saved += applyChapterInfo(document.Chapters, infoByChapter);
        await writeJsonAtomic(config.dataFile, document);
    };
    try {
        const page = await browser.newPage();
        await page.setRequestInterception(true);
        page.on("request", (request) => request.abort());

        for (const [index, chapter] of pending.entries()) {
            try {
                await page.setContent(await fetchWithRetry(chapter), { waitUntil: "domcontentloaded" });
                infoByChapter.set(chapter, await page.evaluate(extractChapterInfo, chapter));
                process.stdout.write(`\r  ${index + 1}/${pending.length} (chapter ${chapter})   `);
            } catch (err) {
                failed.push(chapter);
                console.error(`\n  FAILED chapter ${chapter}: ${err.message}`);
            }
            if ((index + 1) % SAVE_EVERY === 0) await save();
            await sleep(PAUSE_MS);
        }
    } finally {
        await browser.close();
        await save();
    }

    const withoutSummary = pending.filter((chapter) => !infoByChapter.get(chapter)?.ShortSummary);
    const withoutImage = pending.filter((chapter) => infoByChapter.has(chapter) && !infoByChapter.get(chapter).coverChapter);
    console.log(`\nChapters updated: ${saved} of ${pending.length}`);
    if (withoutImage.length) console.log(`Without cover image on the wiki: ${withoutImage.join(", ")}`);
    if (withoutSummary.length) console.log(`Without summary: ${withoutSummary.join(", ")}`);
    if (failed.length) {
        console.error(`Failed: ${failed.join(", ")}. Run it again to retry them.`);
        process.exitCode = 1;
    }
}

main().catch((err) => {
    console.error("Error happened:", err.message);
    process.exitCode = 1;
});
