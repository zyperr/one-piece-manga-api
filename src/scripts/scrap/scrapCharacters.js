// Updates characters with bounties (data/data.json -> Characters) from the wiki API.
//
//   pnpm scrap:characters             downloads and saves
//   pnpm scrap:characters --dry-run   shows summary without saving
import { fetchCharacterPages } from "./fetchCharacters.js";
import { normalizeCharacters } from "./normalizeCharacters.js";
import { readDocument, writeDocument, assertNotEmpty, runMain } from "../lib/dataDocument.js";

async function main() {
    const dryRun = process.argv.includes("--dry-run");
    console.log("Downloading character infoboxes from the wiki API");
    const pages = await fetchCharacterPages();
    const { characters, skipped } = normalizeCharacters(pages);
    assertNotEmpty(characters, "characters");

    console.log(`Found ${characters.length} manga characters with bounties (skipped ${skipped.length} of ${pages.length} pages)`);
    if (dryRun) return console.log("Dry run: nothing was saved");

    await writeDocument({ ...(await readDocument({ fallback: {} })), Characters: characters });
    console.log(`Saved ${characters.length} characters`);
}

runMain(main);
