import Joi from "joi";
import { paginationKeys } from "./pagination.schema.js";

// id of a crew or organization: lowercase words joined by hyphens ("straw-hat-pirates")
export const organizationId = () => Joi.string().trim().lowercase().pattern(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    .messages({ "string.pattern.base": "organization must be the id of a crew or organization e.g. straw-hat-pirates" });

// Query of GET /api/v1/organizations
export const organizationListQuerySchema = Joi.object({
    ...paginationKeys,
    kind: Joi.string().trim().lowercase().valid("crew", "organization")
        .messages({ "any.only": "kind must be one of crew, organization" }),
    name: Joi.string().trim().min(1),
    status: Joi.string().trim().min(1),
    sort: Joi.string().trim().lowercase().valid("name", "debut", "members").default("name"),
});

// Path of GET /api/v1/organizations/:id (and /:id/members)
export const organizationParamsSchema = Joi.object({ id: organizationId().required() });
