import { Router } from "express";
import { asyncHandler } from "../utils/asyncHandler.js";
import { validate } from "../middlewares/validate.js";
import { requireUser } from "../middlewares/session.js";
import { httpError } from "../utils/httpError.js";
import { callbackQuerySchema } from "../schemas/auth.schema.js";
import { keyBodySchema, keyParamsSchema } from "../schemas/account.schema.js";

// /auth: login with GitHub, who am I, logout. `loadSession` and `requireSameOrigin` come from createApp.
export function createAuthRouter({ authController, loadSession, requireSameOrigin, authRateLimit }) {
    const router = Router();
    router.use(loadSession);

    // only the login flow has its own (low) limit: /auth/me is called on every load of the /account page
    router.get("/github", authRateLimit, authController.login);
    router.get(
        "/github/callback",
        authRateLimit,
        authController.clearOauthCookie,
        validate(callbackQuerySchema, "query"),
        asyncHandler(authController.callback),
        authController.callbackQueryError,
    );
    router.get("/me", requireUser, authController.me);
    router.post("/logout", requireSameOrigin, asyncHandler(authController.logout));

    return router;
}

// /account: what the logged-in person can do with their own account, including their API keys.
// Without the pepper (no API keys) /account/keys answers 503; the rest of /account still works.
export function createAccountRouter({ authController, accountController, loadSession, requireSameOrigin, accountRateLimit }) {
    const router = Router();
    router.use(loadSession);

    router.delete("/", requireSameOrigin, requireUser, accountRateLimit, asyncHandler(authController.deleteAccount));

    if (!accountController) {
        router.use("/keys", (req, res, next) => next(httpError(503, "API keys are not available")));
        return router;
    }
    router.get("/keys", requireUser, asyncHandler(accountController.listKeys));
    router.post("/keys", requireSameOrigin, requireUser, accountRateLimit, validate(keyBodySchema, "body"), asyncHandler(accountController.createKey));
    router.delete("/keys/:id", requireSameOrigin, requireUser, accountRateLimit, validate(keyParamsSchema, "params"), asyncHandler(accountController.revokeKey));

    return router;
}
