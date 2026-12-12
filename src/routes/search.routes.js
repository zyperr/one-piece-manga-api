import { Router } from "express";
import { asyncHandler } from "../utils/asyncHandler.js";
import { validate } from "../middlewares/validate.js";
import { searchQuerySchema } from "../schemas/search.schema.js";

export function createSearchRouter({ searchController }) {
    const router = Router();

    router.get("/", validate(searchQuerySchema, "query"), asyncHandler(searchController.search));

    return router;
}
