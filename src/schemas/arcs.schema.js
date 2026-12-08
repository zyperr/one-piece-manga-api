import Joi from "joi";
import { paginationKeys } from "./pagination.schema.js";

// id of an arc: lowercase words joined by hyphens ("romance-dawn")
export const arcId = () => Joi.string().trim().lowercase().pattern(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    .messages({ "string.pattern.base": "arc must be the id of an arc e.g. romance-dawn" });

// Query of GET /api/v1/arcs
export const arcListQuerySchema = Joi.object({
    ...paginationKeys,
    saga: Joi.string().trim().min(1),
});

// Path of GET /api/arcs/:id and /api/v1/arcs/:id/chapters
export const arcParamsSchema = Joi.object({ id: arcId().required() });

// Query of GET /api/v1/arcs/:id/chapters
export const arcChaptersQuerySchema = Joi.object({ ...paginationKeys });
