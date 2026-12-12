import parse from "joi-to-json";

// Joi schema -> OpenAPI 3.1 pieces (parameters and request bodies). Pure: no Express, no I/O.
// The Joi schemas of src/schemas/ stay the single source of the limits (min, max, enum, default, pattern):
// if a limit changes there, the document changes with it.

const LOCATIONS = ["query", "path"];

const toJsonSchema = (joiSchema) => parse(joiSchema, "open-api-3.1");

// joi-to-json ignores `{ invert: true }` on a pattern and would document "must match" for a "must NOT match" rule:
// drop that pattern (only when every pattern of the string is inverted) so the document does not promise the opposite.
function dropInvertedPatterns(description, json) {
    if (!description || !json) return;
    const patterns = (description.rules ?? []).filter((rule) => rule.name === "pattern");
    if (patterns.length > 0 && patterns.every((rule) => rule.args?.options?.invert)) delete json.pattern;
    for (const [key, child] of Object.entries(description.keys ?? {})) dropInvertedPatterns(child, json.properties?.[key]);
    if (Array.isArray(description.items) && description.items.length === 1) dropInvertedPatterns(description.items[0], json.items);
}

const withoutPeer = (peers, name) => peers.filter((peer) => peer !== name).map((peer) => `\`${peer}\``).join(", ");

// Rules between keys (oxor, xor, or) are not part of a parameter's own schema: they become a sentence in its description
function keyNotes(description) {
    const notes = new Map();
    const add = (key, note) => notes.set(key, [...(notes.get(key) ?? []), note]);
    for (const { rel, peers } of description.dependencies ?? []) {
        if (!peers.every((peer) => typeof peer === "string")) continue;
        for (const peer of peers) {
            if (rel === "oxor") add(peer, `Cannot be combined with ${withoutPeer(peers, peer)}.`);
            if (rel === "xor") add(peer, `Send exactly one of ${peers.map((item) => `\`${item}\``).join(", ")}.`);
            if (rel === "or") add(peer, `Send at least one of ${peers.map((item) => `\`${item}\``).join(", ")}.`);
        }
    }
    for (const [key, child] of Object.entries(description.keys ?? {})) {
        if (child.flags?.insensitive && child.flags?.only) add(key, "Case-insensitive.");
    }
    return notes;
}

const joinText = (...parts) => parts.filter(Boolean).join(" ");

// Parameters of a Joi object schema. `location` is "query" or "path" (path parameters are always required).
// `descriptions` is { name: text } for what Joi cannot say (rules written as a custom function, meaning of a value).
export function joiToParameters(schema, location, { descriptions = {} } = {}) {
    if (!LOCATIONS.includes(location)) throw new Error(`location must be one of ${LOCATIONS.join(", ")}`);
    const description = schema.describe();
    const json = toJsonSchema(schema);
    dropInvertedPatterns(description, json);
    const required = new Set(json.required ?? []);
    const notes = keyNotes(description);

    return Object.entries(json.properties ?? {}).map(([name, property]) => {
        const text = joinText(descriptions[name], ...(notes.get(name) ?? []));
        return {
            name,
            in: location,
            required: location === "path" || required.has(name),
            ...(text && { description: text }),
            schema: property,
        };
    });
}

// Request body of a Joi object schema. Files are not part of the Joi schema (multer reads them):
// `files` is { field: { description, contentType } } and each one is documented as a binary string.
export function joiToRequestBody(schema, contentType, { descriptions = {}, files = {} } = {}) {
    const json = toJsonSchema(schema);
    dropInvertedPatterns(schema.describe(), json);
    // the validate middleware drops unknown fields instead of rejecting them
    delete json.additionalProperties;

    const properties = { ...json.properties };
    for (const [name, text] of Object.entries(descriptions)) {
        if (properties[name]) properties[name] = { ...properties[name], description: text };
    }
    const encoding = {};
    for (const [name, file] of Object.entries(files)) {
        properties[name] = { type: "string", format: "binary", ...(file.description && { description: file.description }) };
        if (file.contentType) encoding[name] = { contentType: file.contentType };
    }

    return {
        required: true,
        content: {
            [contentType]: {
                schema: { ...json, properties },
                ...(Object.keys(encoding).length > 0 && { encoding }),
            },
        },
    };
}
