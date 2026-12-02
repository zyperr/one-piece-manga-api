import { httpError } from "../utils/httpError.js";

// Validates req[property] ("query" or "body") with a Joi schema.
// The converted value (numbers, defaults, no unknown fields) is left in req.valid[property].
export const validate = (schema, property) => (req, res, next) => {
    const { value, error } = schema.validate({ ...req[property] }, {
        abortEarly: false,   // report every problem, not just the first
        convert: true,       // "12" -> 12
        stripUnknown: true,  // drop fields that are not in the schema (e.g. a fake id)
    });
    if (error) {
        const err = httpError(400, error.details[0].message);
        err.details = error.details.map((d) => d.message);
        return next(err);
    }
    req.valid = { ...req.valid, [property]: value };
    next();
};
