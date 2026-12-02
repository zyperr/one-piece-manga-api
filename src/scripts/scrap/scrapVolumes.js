import { launch } from "puppeteer"
import { readFile } from "fs/promises"
import { config } from "../../config/env.js"
import { writeJsonAtomic } from "../../utils/fs.js"
import { mergeChapters } from "./mergeChapters.js"
//import {openPageToGetImgs} from "./getImgs.js"
//import {getChaptersInfo} from "./getChapterInfo.js"

const domain = "https://onepiece.fandom.com/wiki/Chapters_and_Volumes/Volumes";

async function getChapters() {
    let browser;
    try {
        console.log("Launching browser")
        browser = await launch({
            headless: false,
            protocolTimeout: 600000,
        });
        console.log("New page")
        const page = await browser.newPage();
        console.log("Setting navigation timeout")
        page.setDefaultNavigationTimeout(120000);
        console.log("Going to domain")
        await page.goto(domain);

        console.log("Evaluating page")
        const chapter = await page.evaluate(() => {
            console.log("Getting all links")
            const element = document.querySelectorAll("table tbody tr ul li > a");

            console.log("Filtering out nulls")
            const dataNoNulls = [...element].filter((el) => el != null && el.textContent != null && el.title != null)
            console.log("Filtering out non japanese chapters")
            const dataNormile = dataNoNulls.filter((el) => el.textContent != "?" && el.title != "wikipedia:Help:Japanese")
            console.log("Mapping data")
            const data = dataNormile.map((el, index) => {
                const pages = el.closest("tbody")?.childNodes[6]?.childNodes[7]
                const volTitle = el.closest("tbody")?.childNodes[6]?.childNodes[3]
                const vol = el.closest("tr").parentElement.firstChild.textContent.replace(/\n/g, "")
                const isChapter = el.title.match(/Chapter \d+/) && pages && volTitle
                if (!isChapter) {
                    console.log(`Non chapter ${index}`)
                    return {
                        id: null,
                        Text: null,
                        Chapter: null,
                        Volume: null,
                        CoverCharacters: null,
                        VolumeTitle: "No provided",
                        TotalPagesPerVolume: 0
                    }
                }
                if (!pages.textContent || !volTitle.textContent) return null // incomplete row: mergeChapters drops it
                console.log(`Mapping chapter ${index}`)
                return {
                    Text: el.textContent,
                    Chapter: parseInt(el.title.split(" ")[1]),
                    Volume: parseInt(vol.split(" ")[1]),
                    CoverCharacters: el.closest("tr").childNodes[3].childNodes[3].textContent.split("\n"),
                    TotalPagesPerVolume: parseInt(pages.textContent.replace(/\n/, "")),
                    VolumeTitle: volTitle.textContent.replace(/\n/, "")
                }
            })
            console.log("Returning data")


            return {
                data,
            }
        })
        // console.log(chapter.data)
        console.log("Writing to json")
        // keep ids, covers and summaries that are already stored
        let existing = []
        try {
            existing = JSON.parse(await readFile(config.dataFile, "utf-8")).Chapters
        } catch {
            console.log("No previous data file, creating a new one")
        }
        const merged = mergeChapters(chapter.data, existing)
        // never overwrite the stored data with an empty result (page changed, blocked, not loaded...)
        if (merged.length === 0) {
            throw new Error("The scrape returned 0 chapters: data/data.json was left untouched")
        }
        await writeJsonAtomic(config.dataFile, { Chapters: merged })
        console.log(`Saved ${merged.length} chapters`)
        console.log("All Done here!")
    } catch (err) {
        console.error("Error happened", err)
    } finally {
        if (browser) {
            console.log("Closing browser")
            await browser.close();
        }
    }
}

getChapters()