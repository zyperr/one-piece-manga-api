import { Router } from "express";
import { asyncHandler } from "../utils/asyncHandler.js";
import { validate } from "../middlewares/validate.js";
import { devilFruitListQuerySchema, devilFruitParamsSchema } from "../schemas/devilFruits.schema.js";

export function createDevilFruitsRouter({ devilFruitsController }) {
    const router = Router();

    router.get("/", validate(devilFruitListQuerySchema, "query"), asyncHandler(devilFruitsController.list));
    router.get("/:id", validate(devilFruitParamsSchema, "params"), asyncHandler(devilFruitsController.getById));

    return router;
}
