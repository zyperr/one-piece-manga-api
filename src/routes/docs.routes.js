import { Router } from "express";
import { publicCacheControl } from "../middlewares/cache.js";

// GET /openapi.json: the OpenAPI document, built once when the app starts and serialized once here.
// CORS comes from createApp (same as /api/v1); the cache is the public one of /api/v1.
export function createDocsRouter({ openApiDocument, cacheMaxAge }) {
    const router = Router();
    const body = JSON.stringify(openApiDocument, null, 2);
    const cacheValue = publicCacheControl(cacheMaxAge);

    router.get("/openapi.json", (req, res) => {
        res.set("Cache-Control", cacheValue);
        res.type("json").send(body);
    });

    return router;
}
