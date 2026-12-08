// Updates the crews and organizations (data/data.json -> Organizations) from the wiki API.
// Needs the Characters (pnpm scrap:characters) to link the members.
//
//   pnpm scrap:organizations             downloads and saves
//   pnpm scrap:organizations --dry-run   shows summary without saving
import { fetchOrganizationSources, fetchRedirects } from "./fetchOrganizations.js";
import { normalizeOrganizations, affiliationNames } from "./normalizeOrganizations.js";
import { readDocument, writeDocument, assertNotEmpty, runMain } from "../lib/dataDocument.js";

const SAMPLE_IDS = ["straw-hat-pirates", "marines", "seven-warlords-of-the-sea"];

function describeSample(organization) {
    const current = organization.Members.filter((m) => m.Current).length;
    const former = organization.Members.length - current;
    const leaders = organization.Leaders.map((l) => `${l.Name}${l.Current ? "" : " (former)"}${l.CharacterId ? "" : " [unmatched]"}`).join(", ") || "-";
    return `  ${organization.Name} (${organization.Kind}): leaders: ${leaders}; members: ${current} current, ${former} former`;
}

async function main() {
    const dryRun = process.argv.includes("--dry-run");
    // No fallback: a broken data file must stop the script, not be replaced
    const document = await readDocument();
    if (!Array.isArray(document.Characters) || document.Characters.length === 0) {
        throw new Error("No Characters in data/data.json: run pnpm scrap:characters first");
    }

    console.log("Downloading crew, organization and group infoboxes from the wiki API");
    const { pagesByKind, simpleBoxGroups, formerGroups } = await fetchOrganizationSources();

    // Only the names that are not already the title of a page with an infobox can be redirects
    const knownTitles = new Set(Object.values(pagesByKind).flat().map((p) => p.title));
    const toResolve = affiliationNames(document.Characters).filter((name) => !knownTitles.has(name));
    console.log(`Resolving ${toResolve.length} affiliation names`);
    const redirects = await fetchRedirects({ names: toResolve });

    const { organizations, skipped, unmatchedAffiliations } = normalizeOrganizations(pagesByKind, document.Characters, {
        formerGroups,
        simpleBoxGroups,
        redirects,
    });
    assertNotEmpty(organizations, "organizations");

    const crews = organizations.filter((o) => o.Kind === "crew").length;
    const linkedMembers = organizations.reduce((total, o) => total + o.Members.length, 0);
    console.log(`Found ${organizations.length} manga groups: ${crews} crews, ${organizations.length - crews} organizations (skipped ${skipped.length} pages)`);
    console.log(`Linked ${linkedMembers} memberships; ${unmatchedAffiliations.length} affiliations without a group (kept as text in the characters)`);

    if (dryRun) {
        for (const id of SAMPLE_IDS) {
            const organization = organizations.find((o) => o.id === id);
            if (organization) console.log(describeSample(organization));
        }
        return console.log("Dry run: nothing was saved");
    }

    await writeDocument({ ...document, Organizations: organizations });
    console.log(`Saved ${organizations.length} organizations`);
}

runMain(main);
