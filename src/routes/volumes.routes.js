import { Router } from "express";
import { asyncHandler } from "../utils/asyncHandler.js";
import { validate } from "../middlewares/validate.js";
import { volumeListQuerySchema, volumeParamsSchema } from "../schemas/volumes.schema.js";

export function createVolumesRouter({ volumesController }) {
    const router = Router();

    router.get("/", validate(volumeListQuerySchema, "query"), asyncHandler(volumesController.list));
    router.get("/:number", validate(volumeParamsSchema, "params"), asyncHandler(volumesController.getByNumber));

    return router;
}
