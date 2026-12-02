import { launch } from "puppeteer";
import { readFile } from "fs/promises";
import { config } from "../../config/env.js";
import { writeJsonAtomic } from "../../utils/fs.js";

// domain: e.g. "https://onepiece.fandom.com"; from/to: chapter range to scrape
async function getChaptersInfo(domain, from = 999, to = 1110) {
    try {
        console.log("Launching browser")
        let timea = 10000 * (to - from + 1)
        const browser = await launch({
            headless: true,
            protocolTimeout: timea,
        });
        console.log("New page")
        const page = await browser.newPage();
        console.log("Setting navigation timeout")
        page.setDefaultNavigationTimeout(timea);
        console.log("Going to domain")


        console.log("Evaluating page")

        let i = from;

        while (i <= to) {
            await page.goto(`${domain}/wiki/Chapter_${i}`);

            const summaryChapter = await page.evaluate(() => {
                return document.querySelector("#Short_Summary")?.parentElement?.nextElementSibling?.textContent
            })
            const coverPageInfo = await page.evaluate(() => {
                return document.querySelector("#Cover_Page")?.parentElement.nextElementSibling?.textContent
            })
            const coverImage = await page.evaluate(() => {
                return document.querySelector(".image")?.childNodes[1]?.src
            })


            console.log("reading json")
            const dataJson = await readFile(config.dataFile, 'utf-8');
            console.log("Parsing json")
            const dataParse = JSON.parse(dataJson);
            console.log("Pushing data to parsed json")
            dataParse.Chapters.forEach((chapter) => {
                if (chapter.Chapter == i) {
                    chapter.ShortSummary = summaryChapter
                    chapter.CoverPageInfo = coverPageInfo
                    chapter.coverChapter = coverImage
                }

            })
            console.log("Writing json")
            try {
                await writeJsonAtomic(config.dataFile, dataParse);
            } catch (e) {
                console.log(e)
            }
            console.log("Going back to list of chapters")
            i++;
        }
        console.log("Closing browser")
        await browser.close();
    } catch (e) {
        console.log(e)
    }
}

export { getChaptersInfo }