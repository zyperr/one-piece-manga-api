import { Router } from "express";
import { createChaptersRouter } from "./chapters.routes.js";
import { createVolumesRouter } from "./volumes.routes.js";
import { createArcsRouter } from "./arcs.routes.js";
import { createCharactersRouter } from "./characters.routes.js";
import { createDevilFruitsRouter } from "./devilFruits.routes.js";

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
                { url: `${baseUrl}/api/arcs`, description: "Get all story arcs", method: "Get" },
                { url: `${baseUrl}/api/arcs/:id`, description: "Get a specific arc", method: "Get" },
                { url: `${baseUrl}/api/arcs/:id/chapters`, description: "Get the chapters of an arc", method: "Get" },
                { url: `${baseUrl}/api/characters`, description: "Get all manga characters with bounties", method: "Get" },
                { url: `${baseUrl}/api/characters/:id`, description: "Get a specific character", method: "Get" },
                { url: `${baseUrl}/api/devil-fruits`, description: "Get all manga Devil Fruits", method: "Get" },
                { url: `${baseUrl}/api/devil-fruits/:id`, description: "Get a specific Devil Fruit", method: "Get" },
            ],
        });
    });

    router.use("/api/chapters", createChaptersRouter(deps));
    router.use("/api/volumes", createVolumesRouter(deps));
    router.use("/api/arcs", createArcsRouter(deps));
    router.use("/api/characters", createCharactersRouter(deps));
    router.use("/api/devil-fruits", createDevilFruitsRouter(deps));
    return router;
}
