// Updates characters with bounties (data/data.json -> Characters) from the wiki API.
//
//   pnpm scrap:characters             downloads and saves
//   pnpm scrap:characters --dry-run   shows summary without saving
import { fetchCharacterPages } from "./fetchCharacters.js";
import { normalizeCharacters } from "./normalizeCharacters.js";
import { readDocument, writeDocument, assertNotEmpty, runMain } from "../lib/dataDocument.js";

function sampleCharacters(characters) {
    const luffy = characters.find((c) => c.id === "monkey-d-luffy");
    const rest = characters.filter((c) => c.id !== "monkey-d-luffy").slice(0, luffy ? 4 : 5);
    return luffy ? [luffy, ...rest] : rest;
}

async function main() {
    const dryRun = process.argv.includes("--dry-run");
    const document = await readDocument();
    console.log("Downloading character infoboxes from the wiki API");
    const pages = await fetchCharacterPages();
    const { characters, skipped } = normalizeCharacters(pages);
    assertNotEmpty(characters, "characters");

    console.log(`Found ${characters.length} manga characters with bounties (skipped ${skipped.length} of ${pages.length} pages)`);
    if (dryRun) {
        for (const c of sampleCharacters(characters)) {
            console.log(`  ${c.Name} | ${c.Epithet ?? "-"} | ${c.Bounty ?? "Unknown"}`);
        }
        return console.log("Dry run: nothing was saved");
    }

    await writeDocument({ ...document, Characters: characters });
    console.log(`Saved ${characters.length} characters`);
}

runMain(main);
