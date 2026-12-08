import { Router } from "express";
import { asyncHandler } from "../utils/asyncHandler.js";
import { validate } from "../middlewares/validate.js";
import { organizationListQuerySchema, organizationParamsSchema } from "../schemas/organizations.schema.js";
import { organizationMembersQuerySchema } from "../schemas/characters.schema.js";

export function createOrganizationsRouter({ organizationsController }) {
    const router = Router();

    router.get("/", validate(organizationListQuerySchema, "query"), asyncHandler(organizationsController.list));
    router.get("/:id", validate(organizationParamsSchema, "params"), asyncHandler(organizationsController.getById));
    router.get("/:id/members", validate(organizationParamsSchema, "params"), validate(organizationMembersQuerySchema, "query"), asyncHandler(organizationsController.members));

    return router;
}
