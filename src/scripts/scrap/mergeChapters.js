import { v4 as uuidv4 } from "uuid";

// Data that the scraper of the volumes page does NOT produce: it must survive a new scrape
const PRESERVED_FIELDS = ["id", "Cover", "ShortSummary", "CoverPageInfo", "coverChapter"];

// Merges freshly scraped chapters with the ones already stored (matched by chapter number).
// A chapter number appears only once in the result (the first one wins).
export function mergeChapters(scraped, existing = []) {
    const byChapter = new Map(existing.map((item) => [item.Chapter, item]));
    const result = new Map();
    for (const item of scraped) {
        if (!item || item.Text == null || item.Volume == null || item.Chapter == null) continue;
        if (result.has(item.Chapter)) continue;
        const old = byChapter.get(item.Chapter) ?? {};
        const merged = { ...item };
        for (const field of PRESERVED_FIELDS) {
            if (old[field] !== undefined) merged[field] = old[field];
        }
        merged.id ??= uuidv4();
        result.set(item.Chapter, merged);
    }
    return [...result.values()];
}
