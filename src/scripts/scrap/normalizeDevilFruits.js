import {
    infoboxFields,
    htmlToText,
    parseDebut,
    splitList,
    cleanName,
    characterSlug,
} from "./normalizeCharacters.js";

const oneLine = (html) => htmlToText(html).replace(/\n+/g, " ").trim() || null;

const capitalize = (word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();

export function parseFruitType(html) {
    // With several lines (e.g. Paramecia <hr> Mythical Zoan) the last one is the current classification
    const raw = htmlToText(html).split("\n").at(-1)?.trim();
    if (!raw) return { Type: null, SubType: null };
    const match = raw.match(/^(?:([A-Za-z]+)\s+)?(Paramecia|Zoan|Logia|Unknown)\b/i);
    if (!match) return { Type: raw, SubType: null };
    return {
        Type: capitalize(match[2]),
        SubType: match[1] ? capitalize(match[1]) : null,
    };
}

export function parseFruitEnglishName(html) {
    const first = splitList(htmlToText(html))[0];
    if (!first) return null;
    return cleanName(first).replace(/\s*\([^)]*\)/g, "").replace(/\s{2,}/g, " ").trim() || null;
}

function parseUserEntry(raw, current, characterByName) {
    const stripped = raw.replace(/[≠†‡]/g, "").trim();
    if (!stripped) return null;
    const notes = [];
    const name = stripped
        .replace(/\(([^)]*)\)/g, (_, note) => {
            const trimmed = note.trim();
            if (trimmed) notes.push(trimmed);
            return "";
        })
        .replace(/\s{2,}/g, " ")
        .trim();
    if (!name) return null;
    // The API only covers the manga: users marked Non-Canon are dropped
    if (notes.some((note) => /^non-canon$/i.test(note))) return null;
    return {
        Name: name,
        CharacterId: characterByName.get(name) ?? null,
        Current: current,
        Note: notes.length > 0 ? notes.join("; ") : null,
    };
}

function parseFruitUsers(fields, characterByName) {
    const seen = new Set();
    const users = [];
    const groups = [
        { html: fields.user, current: true },
        { html: fields.previous, current: false },
    ];
    for (const { html, current } of groups) {
        for (const raw of splitList(htmlToText(html))) {
            const entry = parseUserEntry(raw, current, characterByName);
            if (!entry || seen.has(entry.Name)) continue;
            seen.add(entry.Name);
            users.push(entry);
        }
    }
    return users;
}

// Normalizes raw MediaWiki Devil Fruit pages into { fruits, unmatchedUsers, skipped }.
export function normalizeDevilFruits(pages, characters = []) {
    const characterByName = new Map(characters.map((c) => [c.Name, c.id]));
    const fruits = [];
    const unmatchedUsers = [];
    const skipped = [];

    for (const page of pages) {
        const title = page?.title;
        if (!title || title.includes("/")) {
            skipped.push(title);
            continue;
        }
        const fields = infoboxFields(page?.pageprops?.infoboxes);
        const debut = parseDebut(htmlToText(fields.first));
        if (debut.chapter === null) {
            skipped.push(title);
            continue;
        }

        const fruitDebut = parseDebut(htmlToText(fields.fruit));
        const users = parseFruitUsers(fields, characterByName);
        for (const user of users) {
            if (user.CharacterId === null) unmatchedUsers.push(`${title}: ${user.Name}`);
        }

        fruits.push({
            id: characterSlug(title),
            Name: title,
            JapaneseName: oneLine(fields.jname),
            EnglishName: parseFruitEnglishName(fields.ename),
            Meaning: oneLine(fields.meaning),
            ...parseFruitType(fields.type),
            DebutChapter: debut.chapter,
            DebutEpisode: debut.episode,
            FruitDebutChapter: fruitDebut.chapter,
            Users: users,
        });
    }

    const repeated = fruits.map((f) => f.id).filter((id, i, ids) => ids.indexOf(id) !== i);
    if (repeated.length > 0) throw new Error(`Two devil fruits have the same id: ${[...new Set(repeated)].join(", ")}`);

    fruits.sort((a, b) => a.Name.localeCompare(b.Name));
    return { fruits, unmatchedUsers, skipped };
}
