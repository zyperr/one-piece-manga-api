import { Router } from "express";
import { asyncHandler } from "../utils/asyncHandler.js";

export function createHealthRouter({ healthController }) {
    const router = Router();

    router.get("/", asyncHandler(healthController.check));

    return router;
}
