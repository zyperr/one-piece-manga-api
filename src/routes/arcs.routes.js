import { Router } from "express";
import { asyncHandler } from "../utils/asyncHandler.js";
import { validate } from "../middlewares/validate.js";
import { arcListQuerySchema, arcParamsSchema, arcChaptersQuerySchema } from "../schemas/arcs.schema.js";
import { arcCharactersQuerySchema } from "../schemas/characters.schema.js";

export function createArcsRouter({ arcsController }) {
    const router = Router();

    router.get("/", validate(arcListQuerySchema, "query"), asyncHandler(arcsController.list));
    router.get("/:id", validate(arcParamsSchema, "params"), asyncHandler(arcsController.getById));
    router.get("/:id/chapters", validate(arcParamsSchema, "params"), validate(arcChaptersQuerySchema, "query"), asyncHandler(arcsController.chapters));
    router.get("/:id/characters", validate(arcParamsSchema, "params"), validate(arcCharactersQuerySchema, "query"), asyncHandler(arcsController.characters));

    return router;
}
