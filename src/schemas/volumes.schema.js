import Joi from "joi";
import { paginationKeys } from "./pagination.schema.js";

// Query of GET /api/v1/volumes
export const volumeListQuerySchema = Joi.object({ ...paginationKeys });

// Path of GET /api/v1/volumes/:number
export const volumeParamsSchema = Joi.object({
    number: Joi.number().integer().min(1).required()
        .messages({ "number.base": "number must be an integer >= 1", "number.integer": "number must be an integer >= 1", "number.min": "number must be an integer >= 1" }),
});
