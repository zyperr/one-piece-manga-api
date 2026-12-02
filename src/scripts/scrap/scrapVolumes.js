// Updates data/data.json with the chapters and volumes of the One Piece wiki.
//
//   pnpm scrap                  downloads the page through the wiki's official API
//   pnpm scrap --file page.json uses a file saved from the API (or the page HTML) instead
//
// Existing ids, covers and summaries are kept (see mergeChapters.js).
import { readFile } from "fs/promises";
import { launch } from "puppeteer";
import { config } from "../../config/env.js";
import { writeJsonAtomic } from "../../utils/fs.js";
import { fetchVolumesHtml, htmlFromFile } from "./fetchVolumesHtml.js";
import { extractVolumes } from "./extractVolumes.js";
import { mergeChapters } from "./mergeChapters.js";

// The HTML is read in a headless browser that never visits the wiki: it only gives us a DOM.
async function extractFromHtml(html) {
    const browser = await launch({ headless: true });
    try {
        const page = await browser.newPage();
        await page.setRequestInterception(true);
        page.on("request", (request) => request.abort()); // nothing has to be downloaded to read the DOM
        await page.setContent(html, { waitUntil: "domcontentloaded" });
        return await page.evaluate(extractVolumes);
    } finally {
        await browser.close();
    }
}

async function readStoredData() {
    try {
        return JSON.parse(await readFile(config.dataFile, "utf-8"));
    } catch {
        console.log("No previous data file, creating a new one");
        return { Chapters: [] };
    }
}

function fileFromArgs(argv) {
    const index = argv.indexOf("--file");
    return index === -1 ? undefined : argv[index + 1];
}

async function main() {
    const file = fileFromArgs(process.argv.slice(2));
    console.log(file ? `Reading ${file}` : "Downloading the volumes page from the wiki API");
    const html = file ? await htmlFromFile(file) : await fetchVolumesHtml();

    console.log("Extracting chapters and volumes");
    const { chapters, volumes } = await extractFromHtml(html);
    console.log(`Found ${chapters.length} chapters in ${volumes.length} volumes`);
    // never overwrite the stored data with an empty result (page changed, blocked...)
    if (chapters.length === 0) {
        throw new Error("Nothing was extracted: data/data.json was left untouched");
    }

    const stored = await readStoredData();
    const merged = mergeChapters(chapters, stored.Chapters);
    await writeJsonAtomic(config.dataFile, { ...stored, Chapters: merged, Volumes: volumes });
    console.log(`Saved ${merged.length} chapters and ${volumes.length} volumes`);
}

main().catch((err) => {
    console.error("Error happened:", err.message);
    process.exitCode = 1;
});
