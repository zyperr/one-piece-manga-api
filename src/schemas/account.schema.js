import Joi from "joi";

// Body of POST /account/keys: the name the person gives to the key
export const keyBodySchema = Joi.object({
    name: Joi.string().trim().min(1).max(50).required(),
});

// Params of DELETE /account/keys/:id
export const keyParamsSchema = Joi.object({
    id: Joi.string().uuid().required(),
});
