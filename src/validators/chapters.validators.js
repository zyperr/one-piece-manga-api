import { query } from "express-validator";

export const listQueryRules = [
    query("page").optional().isInt({ min: 1 }).withMessage("page must be an integer >= 1").toInt(),
    query("perPage").optional().isInt({ min: 1, max: 10 }).withMessage("perPage must be an integer between 1 and 10").toInt(),
    query("volume").optional().matches(/^[Vv]olume_\d+$/).withMessage("Name of the volume must contain Volume + numbers e.g. Volume_1"),
];

// Fields accepted by POST /api/chapters (anything else in the body is ignored)
const CHAPTER_FIELDS = ["Text", "Chapter", "Volume", "CoverCharacters", "TotalPagesPerVolume", "VolumeTitle", "ShortSummary", "CoverPageInfo", "coverChapter"];
const INTEGER_FIELDS = ["Chapter", "Volume", "TotalPagesPerVolume"];

// multipart/form-data sends everything as strings: convert them to the types the schema expects
export function normalizeChapterBody(raw = {}) {
    const body = {};
    for (const field of CHAPTER_FIELDS) {
        if (raw[field] !== undefined) body[field] = raw[field];
    }
    for (const field of INTEGER_FIELDS) {
        if (typeof body[field] === "string" && /^\d+$/.test(body[field].trim())) {
            body[field] = parseInt(body[field], 10);
        }
    }
    // CoverCharacters: repeated field, a JSON array string, or a single name
    if (typeof body.CoverCharacters === "string") {
        const value = body.CoverCharacters.trim();
        let parsed;
        if (value.startsWith("[")) {
            try { parsed = JSON.parse(value); } catch { parsed = undefined; }
        }
        body.CoverCharacters = Array.isArray(parsed) ? parsed : [body.CoverCharacters];
    }
    return body;
}
