import { v4 as uuidv4 } from "uuid";

// Data that the scraper of the volumes page does NOT produce: it must survive a new scrape
const PRESERVED_FIELDS = ["id", "Cover", "ShortSummary", "CoverPageInfo", "coverChapter"];

// Merges freshly scraped chapters with the ones already stored (matched by chapter number)
export function mergeChapters(scraped, existing = []) {
    const byChapter = new Map(existing.map((item) => [item.Chapter, item]));
    return scraped
        .filter((item) => item && item.Text !== null && item.Volume !== null && item.Chapter !== null)
        .map((item) => {
            const old = byChapter.get(item.Chapter) ?? {};
            const merged = { ...item };
            for (const field of PRESERVED_FIELDS) {
                if (old[field] !== undefined) merged[field] = old[field];
            }
            merged.id ??= uuidv4();
            return merged;
        });
}
