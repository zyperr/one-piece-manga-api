import { Router } from "express";
import { asyncHandler } from "../utils/asyncHandler.js";
import { validate } from "../middlewares/validate.js";
import { characterListQuerySchema, characterParamsSchema } from "../schemas/characters.schema.js";

export function createCharactersRouter({ charactersController }) {
    const router = Router();

    router.get("/", validate(characterListQuerySchema, "query"), asyncHandler(charactersController.list));
    router.get("/:id", validate(characterParamsSchema, "params"), asyncHandler(charactersController.getById));

    return router;
}
