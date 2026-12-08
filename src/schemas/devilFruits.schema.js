import Joi from "joi";
import { paginationKeys } from "./pagination.schema.js";

// id of a Devil Fruit: lowercase words joined by hyphens ("mera-mera-no-mi", "uo-uo-no-mi-model-seiryu")
export const devilFruitId = () => Joi.string().trim().lowercase().pattern(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    .messages({ "string.pattern.base": "id must be the id of a devil fruit e.g. mera-mera-no-mi" });

// Query of GET /api/v1/devil-fruits
export const devilFruitListQuerySchema = Joi.object({
    ...paginationKeys,
    type: Joi.string().trim().valid("Paramecia", "Zoan", "Logia", "Unknown").insensitive()
        .messages({ "any.only": "type must be one of Paramecia, Zoan, Logia, Unknown" }),
    subType: Joi.string().trim().min(1),
    name: Joi.string().trim().min(1),
    hasUser: Joi.boolean(),
    sort: Joi.string().trim().lowercase().valid("name", "debut").default("name"),
});

// Path of GET /api/v1/devil-fruits/:id
export const devilFruitParamsSchema = Joi.object({ id: devilFruitId().required() });
