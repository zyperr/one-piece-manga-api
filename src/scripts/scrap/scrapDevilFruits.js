// Updates Devil Fruits (data/data.json -> DevilFruits) from the wiki API.
//
//   pnpm scrap:fruits             downloads and saves
//   pnpm scrap:fruits --dry-run   shows summary without saving
import { fetchInfoboxPages } from "./fetchCharacters.js";
import { normalizeDevilFruits, mergeFruitImages } from "./normalizeDevilFruits.js";
import { readDocument, writeDocument, assertNotEmpty, runMain } from "../lib/dataDocument.js";

const SAMPLE_IDS = ["mera-mera-no-mi", "gura-gura-no-mi"];

async function main() {
    const dryRun = process.argv.includes("--dry-run");
    const document = await readDocument();
    if (!Array.isArray(document.Characters) || document.Characters.length === 0) {
        throw new Error("No Characters in data/data.json: run pnpm scrap:characters first");
    }

    console.log("Downloading Devil Fruit infoboxes from the wiki API");
    const pages = await fetchInfoboxPages({ template: "Template:Devil Fruit Box" });
    const normalized = normalizeDevilFruits(pages, document.Characters);
    const { unmatchedUsers, skipped } = normalized;
    assertNotEmpty(normalized.fruits, "devil fruits");
    // Keep the images already uploaded so a later db:seed does not null them
    const fruits = mergeFruitImages(normalized.fruits, document.DevilFruits);
    const kept = fruits.filter((f) => f.Image).length;
    const pendingImages = fruits.filter((f) => f.ImageFile && !f.Image).length;

    console.log(
        `Found ${fruits.length} manga Devil Fruits (skipped ${skipped.length} of ${pages.length} pages, unmatched users: ${unmatchedUsers.length})`
    );
    console.log(`Kept ${kept} uploaded images; ${pendingImages} pending (run pnpm images:fruits)`);
    if (dryRun) {
        for (const id of SAMPLE_IDS) {
            const fruit = fruits.find((f) => f.id === id);
            if (!fruit) continue;
            const users = fruit.Users.map((u) => `${u.Name}${u.Current ? "" : " (previous)"}${u.CharacterId ? "" : " [unmatched]"}`).join(", ");
            console.log(`  ${fruit.Name} (${fruit.Type ?? "-"}): ${users}`);
        }
        return console.log("Dry run: nothing was saved");
    }

    await writeDocument({ ...document, DevilFruits: fruits });
    console.log(`Saved ${fruits.length} Devil Fruits`);
}

runMain(main);
