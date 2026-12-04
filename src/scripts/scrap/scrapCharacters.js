// Updates characters with a bounty or a Devil Fruit (data/data.json -> Characters) from the wiki API.
//
//   pnpm scrap:characters             downloads and saves
//   pnpm scrap:characters --dry-run   shows summary without saving
import { fetchCharacterPages } from "./fetchCharacters.js";
import { normalizeCharacters } from "./normalizeCharacters.js";
import { readDocument, writeDocument, assertNotEmpty, runMain } from "../lib/dataDocument.js";

const SAMPLE_IDS = ["monkey-d-luffy", "rob-lucci"];

function sampleCharacters(characters) {
    const featured = SAMPLE_IDS.map((id) => characters.find((c) => c.id === id)).filter(Boolean);
    const rest = characters.filter((c) => !SAMPLE_IDS.includes(c.id)).slice(0, 5 - featured.length);
    return [...featured, ...rest];
}

async function main() {
    const dryRun = process.argv.includes("--dry-run");
    const document = await readDocument();
    console.log("Downloading character infoboxes from the wiki API");
    const pages = await fetchCharacterPages();
    const { characters, skipped } = normalizeCharacters(pages);
    assertNotEmpty(characters, "characters");

    console.log(`Found ${characters.length} manga characters with a bounty or a Devil Fruit (skipped ${skipped.length} of ${pages.length} pages)`);
    if (dryRun) {
        for (const c of sampleCharacters(characters)) {
            console.log(`  ${c.Name} | ${c.Epithet ?? "-"} | ${c.Bounty ?? (c.HasBounty ? "Unknown" : "No bounty")}`);
        }
        return console.log("Dry run: nothing was saved");
    }

    await writeDocument({ ...document, Characters: characters });
    console.log(`Saved ${characters.length} characters`);
}

runMain(main);
