import Joi from "joi";
import { normalizeText } from "../utils/search.js";

// values of ?types=, as in the table of the ReadMe
export const SEARCH_TYPES = ["characters", "devil-fruits", "organizations", "arcs", "chapters", "volumes"];

// "characters,arcs" -> ["characters", "arcs"] (repeated values are ignored)
const typesList = (value, helpers) => {
    const types = value.split(",").map((type) => type.trim());
    const unknown = types.find((type) => !SEARCH_TYPES.includes(type));
    if (unknown !== undefined) return helpers.message(`types must be a comma separated list of ${SEARCH_TYPES.join(", ")}`);
    return [...new Set(types)];
};

// Query of GET /api/v1/search
export const searchQuerySchema = Joi.object({
    q: Joi.string().trim().min(2).max(100).required().custom((value, helpers) => {
        if (normalizeText(value).length < 2) return helpers.message("q must contain at least 2 letters or numbers");
        return value;
    }),
    types: Joi.string().custom(typesList),
    limit: Joi.number().integer().min(1).max(20).default(5),
});
