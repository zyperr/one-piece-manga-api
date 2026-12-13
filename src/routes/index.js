import { Router } from "express";
import { createChaptersRouter } from "./chapters.routes.js";
import { createVolumesRouter } from "./volumes.routes.js";
import { createArcsRouter } from "./arcs.routes.js";
import { createCharactersRouter } from "./characters.routes.js";
import { createDevilFruitsRouter } from "./devilFruits.routes.js";
import { createOrganizationsRouter } from "./organizations.routes.js";
import { createSearchRouter } from "./search.routes.js";
import { createHealthRouter } from "./health.routes.js";
import { createAuthRouter, createAccountRouter } from "./auth.routes.js";
import { createDocsRouter } from "./docs.routes.js";
import { createDebugRouter } from "./debug.routes.js";

export function createRouter(deps) {
    const router = Router();

    router.get("/", (req, res) => {
        // A browser (Accept prefers text/html) goes to the interactive docs; API clients (curl, fetch: */* or JSON)
        // keep getting the JSON index. 302, not 301: browsers do not remember it forever. Vary: the answer depends on Accept.
        res.vary("Accept");
        if (req.accepts(["json", "html"]) === "html") return res.redirect(302, "/docs");
        const baseUrl = `${req.protocol}://${req.get("host")}`;
        res.json({
            message: "Welcome to One Piece API",
            version: "v1",
            description: "A One piece API that provides you all the current chapter and volumes to 109 with the amount of pages,title,cover,volume title and other information.",
            urls: [
                { url: `${baseUrl}/api/v1/chapters`, description: "Get all chapters", method: "Get" },
                { url: `${baseUrl}/api/v1/chapters/:id`, description: "Get a specific chapter", method: "Get" },
                { url: `${baseUrl}/api/v1/chapters`, description: "Create a new chapter (requires the x-api-key header of an admin)", method: "Post" },
                { url: `${baseUrl}/api/v1/volumes`, description: "Get all volumes", method: "Get" },
                { url: `${baseUrl}/api/v1/volumes/:number`, description: "Get a specific volume", method: "Get" },
                { url: `${baseUrl}/api/v1/arcs`, description: "Get all story arcs", method: "Get" },
                { url: `${baseUrl}/api/v1/arcs/:id`, description: "Get a specific arc", method: "Get" },
                { url: `${baseUrl}/api/v1/arcs/:id/chapters`, description: "Get the chapters of an arc", method: "Get" },
                { url: `${baseUrl}/api/v1/arcs/:id/characters`, description: "Get the characters that debut in an arc", method: "Get" },
                { url: `${baseUrl}/api/v1/characters`, description: "Get all manga characters with bounties", method: "Get" },
                { url: `${baseUrl}/api/v1/characters/:id`, description: "Get a specific character", method: "Get" },
                { url: `${baseUrl}/api/v1/devil-fruits`, description: "Get all manga Devil Fruits", method: "Get" },
                { url: `${baseUrl}/api/v1/devil-fruits/:id`, description: "Get a specific Devil Fruit", method: "Get" },
                { url: `${baseUrl}/api/v1/organizations`, description: "Get all crews and organizations", method: "Get" },
                { url: `${baseUrl}/api/v1/organizations/:id`, description: "Get a specific crew or organization", method: "Get" },
                { url: `${baseUrl}/api/v1/organizations/:id/members`, description: "Get the members (current and former) of a crew or organization", method: "Get" },
                { url: `${baseUrl}/api/v1/search?q=`, description: "Search characters, devil fruits, organizations, arcs, chapters and volumes at once", method: "Get" },
            ],
        });
    });

    router.use(createDocsRouter(deps));
    router.use("/health", createHealthRouter(deps));
    // temporary TRUST_PROXY diagnostic: not mounted at all (plain 404) unless DEBUG_IP=1
    if (deps.debugIp) router.use("/debug", createDebugRouter(deps));
    // login and account (cookie-based): no CORS here, see createApp
    router.use("/auth", deps.authAvailable ? createAuthRouter(deps) : deps.authUnavailable);
    router.use("/account", deps.authAvailable ? createAccountRouter(deps) : deps.authUnavailable);
    // who sends the request (x-api-key), before any /api/v1 route; CORS preflights were answered before reaching it
    // then the limit of whoever it is: their key, or their IP when anonymous
    router.use("/api/v1", deps.apiKeyAuth, ...deps.identityRateLimit);
    router.use("/api/v1/chapters", createChaptersRouter(deps));
    router.use("/api/v1/volumes", createVolumesRouter(deps));
    router.use("/api/v1/arcs", createArcsRouter(deps));
    router.use("/api/v1/characters", createCharactersRouter(deps));
    router.use("/api/v1/devil-fruits", createDevilFruitsRouter(deps));
    router.use("/api/v1/organizations", createOrganizationsRouter(deps));
    router.use("/api/v1/search", createSearchRouter(deps));
    return router;
}
