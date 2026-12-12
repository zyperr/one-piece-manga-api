import { normalizeText, matchScore, fuzzyDistance } from "../utils/search.js";
import { withDeliveryImage } from "../utils/coverUrl.js";

// One entry per searchable type: key of the response, fields to search, how to name, identify and link the result.
// `fields` are { name, values(entity) -> strings } so aliases (an array) and nested titles share one shape.
const single = (name) => ({ name, values: (entity) => [entity[name]] });
const TYPES = {
    characters: {
        key: "characters",
        fields: [single("Name"), single("Epithet"), { name: "Alias", values: (c) => c.Alias ?? [] }, single("JapaneseName"), single("RomanizedName")],
        title: (c) => c.Name,
        id: (c) => c.id,
        path: "characters",
    },
    "devil-fruits": {
        key: "devilFruits",
        fields: [single("Name"), single("EnglishName"), single("JapaneseName"), single("Meaning")],
        title: (f) => f.Name,
        id: (f) => f.id,
        path: "devil-fruits",
        image: true,
    },
    organizations: {
        key: "organizations",
        fields: [single("Name"), single("EnglishName"), single("JapaneseName"), single("RomanizedName")],
        title: (o) => o.Name,
        id: (o) => o.id,
        path: "organizations",
        image: true,
    },
    arcs: {
        key: "arcs",
        fields: [single("Arc"), single("Saga")],
        title: (a) => a.Arc,
        id: (a) => a.id,
        path: "arcs",
    },
    chapters: {
        key: "chapters",
        fields: [single("Text"), single("TextRomaji"), single("TextJapanese")],
        title: (c) => c.Text,
        id: (c) => c.id,
        path: "chapters",
    },
    volumes: {
        key: "volumes",
        fields: [
            { name: "Japan.Title", values: (v) => [v.Japan?.Title] },
            { name: "US.Title", values: (v) => [v.US?.Title] },
        ],
        title: (v) => v.US?.Title ?? v.Japan?.Title,
        id: (v) => v.Volume,
        path: "volumes",
    },
};

// Best (lowest) rank of an entity among its fields, and the field that gave it. `rank(query, normalizedValue)` -> number | null
// On equal rank the field listed first wins (its index in `fields` is its priority).
function bestMatch(entity, fields, query, rank) {
    let best = null;
    for (const [priority, field] of fields.entries()) {
        for (const raw of field.values(entity)) {
            const value = normalizeText(raw);
            if (!value) continue;
            const score = rank(query, value);
            if (score === null) continue;
            if (best === null || score < best.score || (score === best.score && priority < best.priority)) best = { score, priority, match: field.name };
        }
    }
    return best;
}

function byRelevance(a, b) {
    return a.score - b.score || a.priority - b.priority || a.name.length - b.name.length || a.name.localeCompare(b.name);
}

// Global search over every entity, in memory (a few thousand entities: no SQL needed)
export function createSearchService({ charactersRepository, devilFruitsRepository, organizationsRepository, arcsRepository, chaptersRepository, volumesRepository, imageWidth = 600 }) {
    const sources = {
        characters: charactersRepository,
        "devil-fruits": devilFruitsRepository,
        organizations: organizationsRepository,
        arcs: arcsRepository,
        chapters: chaptersRepository,
        volumes: volumesRepository,
    };

    function toItem(type, definition, entity, match) {
        const id = definition.id(entity);
        const item = { type, id, Name: definition.title(entity), match, url: `/api/v1/${definition.path}/${id}` };
        const image = definition.image ? withDeliveryImage(entity, imageWidth).Image : null;
        if (image) item.Image = image;
        return item;
    }

    // entities of one type that match, best first, for a ranking function
    const collect = (entities, definition, query, rank) => entities
        .map((entity) => ({ entity, found: bestMatch(entity, definition.fields, query, rank) }))
        .filter(({ found }) => found !== null)
        .map(({ entity, found }) => ({ entity, score: found.score, priority: found.priority, match: found.match, name: String(definition.title(entity) ?? "") }))
        .sort(byRelevance);

    return {
        async search({ q, types, limit = 5 }) {
            const query = normalizeText(q);
            const requested = types ?? Object.keys(TYPES);
            const entities = new Map(await Promise.all(requested.map(async (type) => [type, await sources[type].findAll()])));

            const run = (rank) => new Map(requested.map((type) => [type, collect(entities.get(type), TYPES[type], query, rank)]));
            let found = run(matchScore);
            // typo tolerance only when the normal search finds nothing at all
            const fuzzy = [...found.values()].every((list) => list.length === 0);
            if (fuzzy) found = run(fuzzyDistance);

            const results = {};
            for (const type of requested) {
                const definition = TYPES[type];
                const list = found.get(type);
                results[definition.key] = {
                    total: list.length,
                    items: list.slice(0, limit).map(({ entity, match }) => toItem(type, definition, entity, match)),
                };
            }
            return { query: q, fuzzy, results };
        },
    };
}
