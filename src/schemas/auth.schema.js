import Joi from "joi";

// Query of GET /auth/github/callback: GitHub sends code + state, or error when the person denies access.
// Any other field (error_description, error_uri...) is dropped by the validate middleware.
export const callbackQuerySchema = Joi.object({
    code: Joi.string().max(200),
    state: Joi.string().max(200),
    error: Joi.string().max(200),
}).or("code", "error");
