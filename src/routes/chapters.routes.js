import { Router } from "express";
import { asyncHandler } from "../utils/asyncHandler.js";
import { validate } from "../middlewares/validate.js";
import { listQuerySchema, chapterBodySchema } from "../schemas/chapters.schema.js";

export function createChaptersRouter({ chaptersController, requireApiKey, upload }) {
    const router = Router();

    router.get("/", validate(listQuerySchema, "query"), asyncHandler(chaptersController.list));
    router.get("/:id", asyncHandler(chaptersController.getById));
    // order matters: authenticate BEFORE parsing/uploading anything, validate once the body is parsed
    router.post("/", requireApiKey, upload.single("Cover"), validate(chapterBodySchema, "body"), asyncHandler(chaptersController.create));

    return router;
}
