// Pure helpers of the global search: no Express, no repositories.

// "Ōka Shichibukai" -> "oka shichibukai" | "Monkey D. Luffy" -> "monkey d luffy". Japanese letters are kept.
export function normalizeText(text) {
    return String(text ?? "")
        .normalize("NFD")
        .replace(/\p{M}/gu, "")
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim();
}

// query and value already normalized. 0 equal | 1 starts with | 2 a word starts with | 3 contains | null no match
export function matchScore(query, value) {
    if (!query || !value) return null;
    if (value === query) return 0;
    if (value.startsWith(query)) return 1;
    if (value.includes(` ${query}`)) return 2;
    if (value.includes(query)) return 3;
    return null;
}

function levenshtein(a, b) {
    let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
        const current = [i];
        for (let j = 1; j <= b.length; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
        }
        previous = current;
    }
    return previous[b.length];
}

// short queries would match almost anything, so they get no typo tolerance
export function allowedDistance(query) {
    if (query.length < 4) return 0;
    return query.length < 8 ? 1 : 2;
}

// Best edit distance between the query and a window of consecutive words of the value (same word count as the query).
// null when it is over the allowed distance (or the query is too short).
export function fuzzyDistance(query, value) {
    const allowed = allowedDistance(query);
    if (allowed === 0 || !value) return null;
    const words = value.split(" ");
    const size = Math.min(query.split(" ").length, words.length);
    let best = null;
    for (let start = 0; start + size <= words.length; start++) {
        const distance = levenshtein(query, words.slice(start, start + size).join(" "));
        if (best === null || distance < best) best = distance;
    }
    return best !== null && best <= allowed ? best : null;
}
