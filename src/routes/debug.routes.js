import { Router } from "express";
import { createDebugController } from "../controllers/debug.controller.js";

// GET /debug/ip: admin API key only, and the same identity rate limit as /api/v1 (the IP shield is global).
// /debug is outside /api/v1, so the key lookup is applied here.
export function createDebugRouter({ apiKeyAuth, requireAdmin, identityRateLimit, trustProxy }) {
    const router = Router();
    const controller = createDebugController({ trustProxy });

    router.get("/ip", apiKeyAuth, ...identityRateLimit, requireAdmin, controller.ip);

    return router;
}
