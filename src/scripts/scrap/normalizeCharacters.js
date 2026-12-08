// Pure parsers and normalizers for One Piece wiki character infoboxes (Template:Char Box).

const NAMED_ENTITIES = {
    amp: "&",
    quot: '"',
    apos: "'",
    lt: "<",
    gt: ">",
    nbsp: " ",
};

function decodeEntities(text) {
    return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity) => {
        const lower = entity.toLowerCase();
        if (lower in NAMED_ENTITIES) return NAMED_ENTITIES[lower];
        if (!lower.startsWith("#")) return match;
        const code = lower.startsWith("#x") ? parseInt(lower.slice(2), 16) : parseInt(lower.slice(1), 10);
        return Number.isInteger(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    });
}

// Converts infobox HTML snippets to clean lines of plain text.
export function htmlToText(html) {
    if (!html) return "";
    const plain = String(html)
        .replace(/<(?:br|hr|li)\b[^>]*>|<\/?(?:p|div)\b[^>]*>/gi, "\n")
        .replace(/<sup\b[^>]*class=["'][^"']*\breference\b[^"']*["'][^>]*>[\s\S]*?<\/sup>/gi, "")
        .replace(/<[^>]*>/g, "");
    return decodeEntities(plain)
        .replace(/\[\d+\]/g, "")
        .split(/\r?\n/)
        .map((line) => line.replace(/[ \t]{2,}/g, " ").trim())
        .filter(Boolean)
        .join("\n");
}

function collectFields(nodes, out) {
    if (!Array.isArray(nodes)) return;
    for (const node of nodes) {
        if (!node || typeof node !== "object") continue;
        if (node.type === "data" && node.data?.source && node.data.value != null) {
            out[node.data.source] = node.data.value;
        }
        if (node.type === "group") {
            collectFields(node.data?.value, out);
        }
    }
}

// Extracts { source: htmlValue } from MediaWiki pageprops.infoboxes JSON string.
export function infoboxFields(infoboxesJson) {
    if (typeof infoboxesJson !== "string" || !infoboxesJson.trim()) return {};
    let parsed;
    try {
        parsed = JSON.parse(infoboxesJson);
    } catch {
        return {};
    }
    if (!Array.isArray(parsed)) return {};
    const fields = {};
    for (const box of parsed) collectFields(box?.data, fields);
    return fields;
}

function collectImages(nodes, out) {
    if (!Array.isArray(nodes)) return;
    for (const node of nodes) {
        if (!node || typeof node !== "object") continue;
        if (node.type === "group") collectImages(node.data?.value, out);
        if (node.type !== "image") continue;
        // The wiki gives an array of images per node; tolerate a single object too
        const images = Array.isArray(node.data) ? node.data : [node.data];
        for (const image of images) {
            if (!image || typeof image.name !== "string" || !image.name.trim()) continue;
            out.push({
                file: image.name.trim(),
                url: typeof image.url === "string" ? image.url : null,
                caption: typeof image.caption === "string" && image.caption.trim() ? image.caption.trim() : null,
            });
        }
    }
}

// Extracts [{ file, url, caption }] from the image nodes of a MediaWiki pageprops.infoboxes JSON string.
export function infoboxImages(infoboxesJson) {
    if (typeof infoboxesJson !== "string" || !infoboxesJson.trim()) return [];
    let parsed;
    try {
        parsed = JSON.parse(infoboxesJson);
    } catch {
        return [];
    }
    if (!Array.isArray(parsed)) return [];
    const images = [];
    for (const box of parsed) collectImages(box?.data, images);
    return images;
}

// Reads the first line containing a bounty amount (including Cross Guild star headers above it).
export function parseBounty(text) {
    const empty = { Bounty: null, BountyAtLeast: false, BountyStars: null };
    if (!text) return empty;
    const lines = String(text)
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
    const amountIndex = lines.findIndex((line) => /\d[\d,]*/.test(line));
    if (amountIndex === -1) return empty;

    const amount = Number(lines[amountIndex].match(/\d[\d,]*/)[0].replace(/,/g, ""));
    const head = lines.slice(0, amountIndex + 1).join("\n");
    const stars = head.match(/★/g)?.length ?? 0;
    return {
        Bounty: amount,
        BountyAtLeast: /at least/i.test(head),
        BountyStars: stars > 0 ? stars : null,
    };
}

// First integer on the last non-empty line.
export function currentAge(text) {
    if (!text) return null;
    const lines = String(text)
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
    const last = lines.at(-1);
    const match = last?.match(/\d+/);
    return match ? Number(match[0]) : null;
}

// Number before "cm" on the last non-empty line.
export function currentHeight(text) {
    if (!text) return null;
    const lines = String(text)
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
    const last = lines.at(-1);
    const match = last?.match(/(\d[\d,]*(?:\.\d+)?)\s*cm/i);
    return match ? Number(match[1].replace(/,/g, "")) : null;
}

// "Chapter 442; Episode 337" -> { chapter: 442, episode: 337 }; "Movie 2" -> { chapter: null, episode: null }
export function parseDebut(text) {
    if (!text) return { chapter: null, episode: null };
    const chapter = text.match(/\bChapter\s+(\d+)/i);
    const episode = text.match(/\bEpisode\s+(\d+)/i);
    return {
        chapter: chapter ? Number(chapter[1]) : null,
        episode: episode ? Number(episode[1]) : null,
    };
}

const READING_OR_DUB = /[\u3040-\u30ff\u3400-\u9fff?]|\b(dub|english version|funimation|4kids|viz|odex|bstation|netflix|official translation)/i;

function findClosingParen(text, openIndex) {
    let depth = 0;
    for (let i = openIndex; i < text.length; i++) {
        if (text[i] === "(") depth += 1;
        else if (text[i] === ")") {
            depth -= 1;
            if (depth === 0) return i;
        }
    }
    return -1;
}

function stripReadingParens(text) {
    let out = "";
    for (let i = 0; i < text.length; i++) {
        if (text[i] !== "(") {
            out += text[i];
            continue;
        }
        const close = findClosingParen(text, i);
        if (close === -1) {
            out += text[i];
            continue;
        }
        const inside = text.slice(i + 1, close);
        if (READING_OR_DUB.test(inside)) {
            i = close;
            continue;
        }
        out += `(${stripReadingParens(inside)})`;
        i = close;
    }
    return out;
}

export function splitList(text) {
    if (!text) return [];
    const items = [];
    let current = "";
    let depth = 0;

    for (const ch of String(text)) {
        if (ch === "(") depth += 1;
        else if (ch === ")" && depth > 0) depth -= 1;

        if (depth === 0 && (ch === ";" || ch === "\n" || ch === "\r")) {
            const trimmed = current.trim();
            if (trimmed) items.push(trimmed);
            current = "";
            continue;
        }
        current += ch;
    }

    const trimmed = current.trim();
    if (trimmed) items.push(trimmed);
    return items;
}

// Removes double quotes, Japanese reading parentheticals and dub/translation notes.
export function cleanName(text) {
    if (!text) return "";
    return stripReadingParens(String(text))
        .replace(/["“”]/g, "")
        .replace(/\s{2,}/g, " ")
        .trim();
}

// "Monkey D. Luffy" -> "monkey-d-luffy" (same rule as arcSlug, without stripping suffixes).
export function characterSlug(title) {
    return String(title)
        .replace(/_/g, " ")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
}

function oneLine(html) {
    return htmlToText(html).replace(/\n+/g, " ").trim() || null;
}

function parseDevilFruits(fields) {
    const suffixes = Object.keys(fields)
        .map((key) => key.match(/^dfname(\d*)$/)?.[1])
        .filter((suffix) => suffix !== undefined)
        .sort((a, b) => (a ? Number(a) : 0) - (b ? Number(b) : 0));

    const fruits = [];
    for (const suffix of suffixes) {
        const name = oneLine(fields[`dfname${suffix}`]);
        if (!name) continue;
        fruits.push({
            Name: name,
            EnglishName: oneLine(fields[`dfename${suffix}`]),
            Meaning: oneLine(fields[`dfmeaning${suffix}`]),
            Type: oneLine(fields[`dftype${suffix}`]),
        });
    }
    return fruits;
}

// Normalizes one wiki character page; returns null if it has neither a bounty nor a Devil Fruit, or no manga chapter debut.
export function normalizeCharacter(title, fields) {
    if (!title || !fields) return null;
    const bountyText = htmlToText(fields.bounty);
    const devilFruits = parseDevilFruits(fields);
    if (!bountyText && devilFruits.length === 0) return null;

    const debut = parseDebut(htmlToText(fields.first));
    if (debut.chapter === null) return null;

    const epithets = splitList(htmlToText(fields.epithet)).map(cleanName).filter(Boolean);
    return {
        id: characterSlug(title),
        Name: title,
        JapaneseName: oneLine(fields.jname),
        RomanizedName: oneLine(fields.rname),
        Epithet: epithets[0] ?? null,
        Alias: splitList(htmlToText(fields.alias)).map(cleanName).filter(Boolean),
        // HasBounty separates "bounty unknown" (true, Bounty null) from "no bounty at all" (false)
        HasBounty: Boolean(bountyText),
        ...parseBounty(bountyText),
        Status: oneLine(fields.status) ?? "Unknown",
        Age: currentAge(htmlToText(fields.age) || htmlToText(fields.age2)),
        Birthday: oneLine(fields.birth),
        HeightCm: currentHeight(htmlToText(fields.height)),
        Origin: oneLine(fields.origin),
        Affiliations: splitList(htmlToText(fields.affiliation)),
        Occupations: splitList(htmlToText(fields.occupation)),
        DevilFruits: devilFruits,
        DebutChapter: debut.chapter,
        DebutEpisode: debut.episode,
    };
}

// Normalizes raw MediaWiki pages [{ title, pageprops }] into { characters, skipped } sorted by Name.
export function normalizeCharacters(pages) {
    const characters = [];
    const skipped = [];
    for (const page of pages) {
        if (page?.title?.includes("/")) {
            skipped.push(page.title);
            continue;
        }
        const fields = infoboxFields(page?.pageprops?.infoboxes);
        const character = normalizeCharacter(page?.title, fields);
        if (!character) {
            skipped.push(page?.title);
            continue;
        }
        characters.push(character);
    }

    const repeated = characters.map((c) => c.id).filter((id, index, ids) => ids.indexOf(id) !== index);
    if (repeated.length > 0) throw new Error(`Two characters have the same id: ${[...new Set(repeated)].join(", ")}`);

    characters.sort((a, b) => a.Name.localeCompare(b.Name));
    return { characters, skipped };
}
