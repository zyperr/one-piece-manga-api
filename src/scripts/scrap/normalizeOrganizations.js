import {
    htmlToText,
    parseBounty,
    parseDebut,
    splitList,
    cleanName,
    characterSlug,
    infoboxImages,
} from "./normalizeCharacters.js";
import { parseFruitEnglishName } from "./normalizeDevilFruits.js";

// Pure normalization of the crew / organization infoboxes (Template:Crew Box, Organization Box and Simple Box).

// Labels (lowercase) that mark a leader; the label itself is kept as the Role
const LEADER_LABELS = new Set([
    "captain", "leader", "leader(s)", "leaders", "chief", "boss", "president", "supreme commander",
    "fleet admiral", "admiral", "governor-general", "matriarch", "patriarch", "princess", "bandmaster",
]);

// label (lowercase) -> field of the organization; any other label is ignored
const LABEL_FIELDS = {
    affiliation: "affiliations",
    affiliates: "affiliations",
    occupation: "occupation",
    status: "status",
    "total bounty": "bounty",
    "total former bounty": "bounty",
    "main ship": "ships",
    ship: "ships",
    residency: "residency",
};

// A note with one of these whole words means the person or group is no longer part of it ("formerly" does not count:
// it describes a previous sub-unit inside the same group)
const FORMER_NOTE = /\b(former|disbanded|dissolved|defected|resigned|post mortem|deceased|retired|expelled|revoked|left)\b/i;

// A note with one of these words means the entry is not from the manga canon: it is discarded
const DISCARDED_NOTE = /\b(non-canon|filler|movie)\b/i;

const oneLine = (html) => htmlToText(html).replace(/\n+/g, " ").trim() || null;

function cleanLabel(label) {
    return oneLine(label)?.replace(/\s*:\s*$/, "").trim() ?? "";
}

function collectLabeled(nodes, out) {
    if (!Array.isArray(nodes)) return;
    for (const node of nodes) {
        if (!node || typeof node !== "object") continue;
        if (node.type === "data" && node.data?.source && node.data.value != null) {
            out.push({ source: node.data.source, label: cleanLabel(node.data.label), value: node.data.value });
        }
        if (node.type === "group") collectLabeled(node.data?.value, out);
    }
}

// Extracts [{ source, label, value }] from the MediaWiki pageprops.infoboxes JSON string.
// The generic fields (extra1, extra2...) only mean something through their label, which comes without HTML or trailing colon.
export function infoboxLabeledFields(infoboxesJson) {
    if (typeof infoboxesJson !== "string" || !infoboxesJson.trim()) return [];
    let parsed;
    try {
        parsed = JSON.parse(infoboxesJson);
    } catch {
        return [];
    }
    if (!Array.isArray(parsed)) return [];
    const fields = [];
    for (const box of parsed) collectLabeled(box?.data, fields);
    return fields;
}

// "Sakazuki (Current)" -> { Name: "Sakazuki", Current: true, Note: "Current" }
// Returns null for entries with a non-canon, filler or movie note.
export function parseMemberEntry(raw) {
    const notes = [];
    const name = String(raw)
        .replace(/\(([^)]*)\)/g, (_, note) => {
            const trimmed = note.trim();
            if (trimmed) notes.push(trimmed);
            return "";
        })
        .replace(/\s{2,}/g, " ")
        .trim();
    if (notes.some((note) => DISCARDED_NOTE.test(note))) return null;
    return {
        Name: name,
        Current: !notes.some((note) => FORMER_NOTE.test(note)),
        Note: notes.length > 0 ? notes.join("; ") : null,
    };
}

function parseList(html) {
    return splitList(htmlToText(html)).map(parseMemberEntry).filter((entry) => entry?.Name);
}

function uniqueByName(entries) {
    const seen = new Set();
    return entries.filter((entry) => {
        if (seen.has(entry.Name)) return false;
        seen.add(entry.Name);
        return true;
    });
}

// The wiki uses this placeholder file for "no picture": it is not an image of the group
const NO_PICTURE_FILE = /^nopicavailable(\.[a-z0-9]+)?$/i;

// "Current Jolly Roger" is the main image; without a "current" caption the first one is.
// The other images keep their caption (null when empty).
export function parseOrganizationImages(images) {
    const seen = new Set();
    const real = (Array.isArray(images) ? images : []).filter((image) => {
        if (!image?.file || NO_PICTURE_FILE.test(image.file) || seen.has(image.file)) return false;
        seen.add(image.file);
        return true;
    });
    const main = real.find((image) => image.caption && /\bcurrent\b/i.test(image.caption)) ?? real[0];
    return {
        ImageFile: main?.file ?? null,
        OtherImageFiles: real.filter((image) => image !== main).map((image) => ({ Caption: image.caption || null, File: image.file })),
    };
}

const firstBySource = (fields, source) => fields.find((field) => field.source === source)?.value;

// Normalizes one wiki page; returns null for sub pages and pages without a manga chapter debut.
// Leaders and Affiliations come with null ids and Members empty: normalizeOrganizations links them.
// `images` are the infobox images of the whole page (see infoboxImages), from all its infoboxes.
export function normalizeOrganization(title, kind, labeledFields, { formerGroups = new Set(), images = [] } = {}) {
    if (!title || title.includes("/") || !Array.isArray(labeledFields)) return null;
    const debut = parseDebut(htmlToText(firstBySource(labeledFields, "first")));
    if (debut.chapter === null) return null;

    const byField = {};
    const leaders = [];
    const ships = [];
    for (const { label, value } of labeledFields) {
        const key = label.toLowerCase();
        if (LEADER_LABELS.has(key)) {
            for (const entry of parseList(value)) {
                leaders.push({ Name: entry.Name, CharacterId: null, Role: label, Current: entry.Current });
            }
            continue;
        }
        const target = LABEL_FIELDS[key];
        if (!target) continue;
        if (target === "ships") {
            ships.push(...splitList(htmlToText(value)).map(cleanName).filter(Boolean));
            continue;
        }
        // the first label found for a field wins (Total Bounty before Total Former Bounty)
        byField[target] ??= value;
    }

    const bounty = parseBounty(htmlToText(byField.bounty));
    const status = oneLine(byField.status) ?? (new Set(formerGroups).has(title) ? "Disbanded" : null);
    return {
        id: characterSlug(title),
        Name: title,
        Kind: kind,
        JapaneseName: oneLine(firstBySource(labeledFields, "jname")),
        RomanizedName: oneLine(firstBySource(labeledFields, "rname")),
        EnglishName: parseFruitEnglishName(firstBySource(labeledFields, "ename")),
        DebutChapter: debut.chapter,
        DebutEpisode: debut.episode,
        Status: status,
        Occupation: oneLine(byField.occupation),
        Residency: oneLine(byField.residency),
        TotalBounty: bounty.Bounty,
        TotalBountyAtLeast: bounty.BountyAtLeast,
        ...parseOrganizationImages(images),
        Ships: [...new Set(ships)],
        Leaders: uniqueByName(leaders),
        Affiliations: uniqueByName(parseList(byField.affiliations)).map((entry) => ({
            Name: entry.Name,
            OrganizationId: null,
            Current: entry.Current,
        })),
        Members: [],
    };
}

// Keeps the uploaded images of the previous run (Image, OtherImages) when the wiki file did not change.
// OtherImages only store { Caption, Image }, so the file is checked against the stored OtherImageFiles.
export function mergeOrganizationImages(newOrgs, storedOrgs = []) {
    const stored = new Map((Array.isArray(storedOrgs) ? storedOrgs : []).map((org) => [org.id, org]));
    return newOrgs.map((org) => {
        const previous = stored.get(org.id);
        if (!previous) return org;
        const merged = { ...org };
        if (previous.Image && org.ImageFile && previous.ImageFile === org.ImageFile) merged.Image = previous.Image;
        const others = [];
        for (const other of org.OtherImageFiles ?? []) {
            const sameFile = (previous.OtherImageFiles ?? []).some((old) => old.Caption === other.Caption && old.File === other.File);
            const uploaded = (previous.OtherImages ?? []).find((old) => old.Caption === other.Caption && old.Image);
            if (sameFile && uploaded) others.push({ Caption: uploaded.Caption, Image: uploaded.Image });
        }
        if (others.length > 0) merged.OtherImages = others;
        return merged;
    });
}

// Distinct names written in the `Affiliations` of the characters (notes removed): what the wiki must resolve as redirects.
export function affiliationNames(characters) {
    const names = new Set();
    for (const character of characters) {
        for (const raw of character.Affiliations ?? []) {
            const entry = parseMemberEntry(raw);
            if (entry?.Name) names.add(entry.Name);
        }
    }
    return [...names];
}

const byCurrentThenId = (a, b) => Number(b.Current) - Number(a.Current) || a.CharacterId.localeCompare(b.CharacterId);

// Fills Members of each organization from the Affiliations of the characters.
// `redirects` is a Map name -> page title; the resolved name must match the title of an organization exactly.
// Returns { organizations, unmatched } where unmatched lists "Character: affiliation" that match no organization.
export function buildMemberships(organizations, characters, redirects = new Map()) {
    const byTitle = new Map(organizations.map((org) => [org.Name, org.id]));
    const members = new Map(organizations.map((org) => [org.id, new Map()]));
    const unmatched = [];

    for (const character of characters) {
        for (const raw of character.Affiliations ?? []) {
            const entry = parseMemberEntry(raw);
            if (!entry?.Name) continue;
            const { Name, Current, Note } = entry;
            const organizationId = byTitle.get(redirects.get(Name) ?? Name);
            if (!organizationId) {
                unmatched.push(`${character.Name}: ${Name}`);
                continue;
            }
            const list = members.get(organizationId);
            if (list.has(character.id)) continue;
            list.set(character.id, { CharacterId: character.id, Current, Note });
        }
    }

    return {
        organizations: organizations.map((org) => ({ ...org, Members: [...members.get(org.id).values()].sort(byCurrentThenId) })),
        unmatched,
    };
}

// Normalizes raw pages { crew, organization, simpleBox } into { organizations, skipped, unmatchedAffiliations }.
// Simple Box pages only count when their title is in `simpleBoxGroups` (it is also used for concepts like Belly).
export function normalizeOrganizations(pagesByKind, characters = [], { formerGroups = new Set(), simpleBoxGroups = new Set(), redirects = new Map() } = {}) {
    const groups = new Set(simpleBoxGroups);
    const sources = [
        { kind: "crew", pages: pagesByKind?.crew ?? [] },
        { kind: "organization", pages: pagesByKind?.organization ?? [] },
        { kind: "organization", pages: pagesByKind?.simpleBox ?? [], onlyGroups: true },
    ];

    const seenTitles = new Set();
    const skipped = [];
    const organizations = [];
    for (const { kind, pages, onlyGroups } of sources) {
        for (const page of pages) {
            const title = page?.title;
            // a page can use two templates: the first one wins
            if (seenTitles.has(title)) continue;
            seenTitles.add(title);
            if (onlyGroups && !groups.has(title)) {
                skipped.push(title);
                continue;
            }
            const organization = normalizeOrganization(title, kind, infoboxLabeledFields(page?.pageprops?.infoboxes), {
                formerGroups,
                images: infoboxImages(page?.pageprops?.infoboxes),
            });
            if (!organization) {
                skipped.push(title);
                continue;
            }
            organizations.push(organization);
        }
    }

    const repeated = organizations.map((o) => o.id).filter((id, i, ids) => ids.indexOf(id) !== i);
    if (repeated.length > 0) throw new Error(`Two organizations have the same id: ${[...new Set(repeated)].join(", ")}`);

    const characterByName = new Map(characters.map((c) => [c.Name, c.id]));
    const organizationByName = new Map(organizations.map((o) => [o.Name, o.id]));
    const linked = organizations.map((org) => ({
        ...org,
        Leaders: org.Leaders.map((leader) => ({ ...leader, CharacterId: characterByName.get(leader.Name) ?? null })),
        Affiliations: org.Affiliations.map((item) => ({ ...item, OrganizationId: organizationByName.get(item.Name) ?? null })),
    }));

    const { organizations: withMembers, unmatched } = buildMemberships(linked, characters, redirects);
    withMembers.sort((a, b) => a.Name.localeCompare(b.Name));
    return { organizations: withMembers, skipped, unmatchedAffiliations: unmatched };
}
