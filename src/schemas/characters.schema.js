import Joi from "joi";
import { paginationKeys } from "./pagination.schema.js";
import { devilFruitId } from "./devilFruits.schema.js";
import { arcId } from "./arcs.schema.js";
import { organizationId } from "./organizations.schema.js";

// id of a character: lowercase words joined by hyphens ("monkey-d-luffy")
export const characterId = () => Joi.string().trim().lowercase().pattern(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    .messages({ "string.pattern.base": "character must be the id of a character e.g. monkey-d-luffy" });

export const characterSortKey = () => Joi.string().trim().lowercase().valid("name", "bounty").default("name");

// Query of GET /api/v1/characters
export const characterListQuerySchema = Joi.object({
    ...paginationKeys,
    name: Joi.string().trim().min(1),
    status: Joi.string().trim().min(1),
    devilFruit: Joi.boolean(),
    affiliation: Joi.string().trim().min(1),
    fruit: devilFruitId(),
    fruitType: Joi.string().trim().insensitive().valid("Paramecia", "Zoan", "Logia", "Unknown"),
    arc: arcId(),
    organization: organizationId(),
    saga: Joi.string().trim().min(1),
    minBounty: Joi.number().integer().min(0),
    maxBounty: Joi.number().integer().min(0),
    sort: characterSortKey(),
}).custom((query, helpers) => {
    if (query.minBounty !== undefined && query.maxBounty !== undefined && query.minBounty > query.maxBounty) {
        return helpers.message("minBounty must be less than or equal to maxBounty");
    }
    return query;
});

// Query of GET /api/v1/arcs/:id/characters
export const arcCharactersQuerySchema = Joi.object({ ...paginationKeys, sort: characterSortKey() });

// Query of GET /api/v1/organizations/:id/members: current=true only the current members, current=false only the former ones
export const organizationMembersQuerySchema = Joi.object({ ...paginationKeys, sort: characterSortKey(), current: Joi.boolean() });

// Path of GET /api/v1/characters/:id
export const characterParamsSchema = Joi.object({ id: characterId().required() });
