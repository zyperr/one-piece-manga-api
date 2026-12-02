import Joi from "joi";

// Query of GET /api/chapters. Strings coming from the URL are converted to numbers.
export const listQuerySchema = Joi.object({
    page: Joi.number().integer().min(1).default(1)
        .messages({ "number.base": "page must be an integer >= 1", "number.integer": "page must be an integer >= 1", "number.min": "page must be an integer >= 1" }),
    perPage: Joi.number().integer().min(1).max(10).default(10)
        .messages({ "number.base": "perPage must be an integer between 1 and 10", "number.integer": "perPage must be an integer between 1 and 10", "number.min": "perPage must be an integer between 1 and 10", "number.max": "perPage must be an integer between 1 and 10" }),
    volume: Joi.string().pattern(/^[Vv]olume_\d+$/)
        .messages({ "string.pattern.base": "Name of the volume must contain Volume + numbers e.g. Volume_1" }),
});

// Body of POST /api/chapters (multipart/form-data: every value arrives as a string, Joi converts them).
// Fields that are not listed here are removed (see validate middleware).
export const chapterBodySchema = Joi.object({
    Text: Joi.string().trim().min(1).required(),
    Chapter: Joi.number().integer().min(1).required(),
    Volume: Joi.number().integer().min(1).required(),
    // a repeated field gives an array, a single value is wrapped into one
    CoverCharacters: Joi.array()
        .items(Joi.string().trim().min(1).pattern(/^\[/, { invert: true, name: "JSON array" }))
        .single()
        .required()
        .messages({ "string.pattern.invert.name": "CoverCharacters must be sent as a repeated field, not as a JSON array" }),
    TotalPagesPerVolume: Joi.number().integer().min(1).required(),
    VolumeTitle: Joi.string().trim().required(),
    ShortSummary: Joi.string().allow(""),
    CoverPageInfo: Joi.string().allow(""),
    coverChapter: Joi.string().allow(""),
});
