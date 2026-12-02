import { Router } from "express";
import { createChaptersRouter } from "./chapters.routes.js";
import { createVolumesRouter } from "./volumes.routes.js";

export function createRouter(deps) {
    const router = Router();

    router.get("/", (req, res) => {
        const baseUrl = `${req.protocol}://${req.get("host")}`;
        res.json({
            message: "Welcome to One Piece API",
            description: "A One piece API that provides you all the current chapter and volumes to 109 with the amount of pages,title,cover,volume title and other information.",
            urls: [
                { url: `${baseUrl}/api/chapters`, description: "Get all chapters", method: "Get" },
                { url: `${baseUrl}/api/chapters/:id`, description: "Get a specific chapter", method: "Get" },
                { url: `${baseUrl}/api/chapters`, description: "Create a new chapter (requires x-api-key header)", method: "Post" },
                { url: `${baseUrl}/api/volumes`, description: "Get all volumes", method: "Get" },
                { url: `${baseUrl}/api/volumes/:number`, description: "Get a specific volume", method: "Get" },
            ],
        });
    });

    router.use("/api/chapters", createChaptersRouter(deps));
    router.use("/api/volumes", createVolumesRouter(deps));
    return router;
}
