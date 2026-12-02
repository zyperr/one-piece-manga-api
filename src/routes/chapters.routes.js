import { Router } from "express";
import { asyncHandler } from "../utils/asyncHandler.js";
import { listQueryRules } from "../validators/chapters.validators.js";

export function createChaptersRouter({ chaptersController, requireApiKey, upload }) {
    const router = Router();

    router.get("/", listQueryRules, asyncHandler(chaptersController.list));
    router.get("/:id", asyncHandler(chaptersController.getById));
    // order matters: authenticate BEFORE parsing/uploading anything
    router.post("/", requireApiKey, upload.single("Cover"), asyncHandler(chaptersController.create));

    return router;
}
