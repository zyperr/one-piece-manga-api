import Joi from "joi";
import { paginationKeys } from "./pagination.schema.js";

// id of a character: lowercase words joined by hyphens ("monkey-d-luffy")
export const characterId = () => Joi.string().trim().lowercase().pattern(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    .messages({ "string.pattern.base": "character must be the id of a character e.g. monkey-d-luffy" });

// Query of GET /api/v1/characters
export const characterListQuerySchema = Joi.object({
    ...paginationKeys,
    name: Joi.string().trim().min(1),
    status: Joi.string().trim().min(1),
    devilFruit: Joi.boolean(),
    affiliation: Joi.string().trim().min(1),
    sort: Joi.string().trim().lowercase().valid("name", "bounty").default("name"),
});

// Path of GET /api/v1/characters/:id
export const characterParamsSchema = Joi.object({ id: characterId().required() });
