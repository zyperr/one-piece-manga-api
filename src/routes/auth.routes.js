import { Router } from "express";
import { asyncHandler } from "../utils/asyncHandler.js";
import { validate } from "../middlewares/validate.js";
import { requireUser } from "../middlewares/session.js";
import { callbackQuerySchema } from "../schemas/auth.schema.js";

// /auth: login with GitHub, who am I, logout. `loadSession` and `requireSameOrigin` come from createApp.
export function createAuthRouter({ authController, loadSession, requireSameOrigin }) {
    const router = Router();
    router.use(loadSession);

    router.get("/github", authController.login);
    router.get(
        "/github/callback",
        authController.clearOauthCookie,
        validate(callbackQuerySchema, "query"),
        asyncHandler(authController.callback),
        authController.callbackQueryError,
    );
    router.get("/me", requireUser, authController.me);
    router.post("/logout", requireSameOrigin, asyncHandler(authController.logout));

    return router;
}

// /account: what the logged-in person can do with their own account (more in the next round)
export function createAccountRouter({ authController, loadSession, requireSameOrigin }) {
    const router = Router();
    router.use(loadSession);

    router.delete("/", requireSameOrigin, requireUser, asyncHandler(authController.deleteAccount));

    return router;
}
