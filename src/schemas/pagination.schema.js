import Joi from "joi";

// page / perPage of the listing endpoints. Strings coming from the URL are converted to numbers.
export const paginationKeys = {
    page: Joi.number().integer().min(1).default(1)
        .messages({ "number.base": "page must be an integer >= 1", "number.integer": "page must be an integer >= 1", "number.min": "page must be an integer >= 1" }),
    perPage: Joi.number().integer().min(1).max(10).default(10)
        .messages({ "number.base": "perPage must be an integer between 1 and 10", "number.integer": "perPage must be an integer between 1 and 10", "number.min": "perPage must be an integer between 1 and 10", "number.max": "perPage must be an integer between 1 and 10" }),
};
