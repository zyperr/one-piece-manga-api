// Updates the story arcs (data/data.json -> Arcs) from the "Story Arcs" page of the wiki, through its official API.
//
//   pnpm scrap:arcs             downloads and saves
//   pnpm scrap:arcs --dry-run   shows what it found without saving
import { launch } from "puppeteer";
import { fetchArcsHtml } from "./fetchArcsHtml.js";
import { extractArcs } from "./extractArcs.js";
import { normalizeArcs, findChapterGaps } from "./normalizeArcs.js";
import { readDocument, writeDocument, assertNotEmpty, runMain } from "../lib/dataDocument.js";

// The HTML is read in a headless browser that never visits the wiki: it only gives us a DOM.
async function extractFromHtml(html) {
    const browser = await launch({ headless: true });
    try {
        const page = await browser.newPage();
        await page.setRequestInterception(true);
        page.on("request", (request) => request.abort());
        await page.setContent(html, { waitUntil: "domcontentloaded" });
        return await page.evaluate(extractArcs);
    } finally {
        await browser.close();
    }
}

async function main() {
    const dryRun = process.argv.includes("--dry-run");
    console.log("Downloading the story arcs page from the wiki API");
    const { arcs, skipped } = normalizeArcs(await extractFromHtml(await fetchArcsHtml()));
    assertNotEmpty(arcs, "arcs");

    console.log(`Found ${arcs.length} arcs (skipped without chapters: ${skipped.join(", ") || "none"})`);
    for (const arc of arcs) {
        console.log(`  ${arc.Saga} | ${arc.Arc} | chapters ${arc.ChapterStart}-${arc.ChapterEnd ?? "..."}`);
    }
    const problems = findChapterGaps(arcs);
    for (const problem of problems) console.warn(`WARNING: ${problem}`);

    if (dryRun) return console.log("Dry run: nothing was saved");
    await writeDocument({ ...(await readDocument()), Arcs: arcs });
    console.log(`Saved ${arcs.length} arcs`);
}

runMain(main);
