import { OAUTH_COOKIE, OAUTH_COOKIE_MAX_AGE_MS, SESSION_COOKIE, oauthCookieOptions, sessionCookieOptions } from "../utils/authCookies.js";

const LOGIN_FAILED = "/account?error=login";

export function createAuthController({ authService, authConfig, logger = console }) {
    const oauthOptions = oauthCookieOptions(authConfig.cookieSecure);
    const sessionOptions = sessionCookieOptions(authConfig.cookieSecure);

    return {
        // Runs before the query validation so the op_oauth cookie is removed whatever happens next
        clearOauthCookie(req, res, next) {
            res.clearCookie(OAUTH_COOKIE, oauthOptions);
            next();
        },

        login(req, res) {
            const { url, cookieValue } = authService.startLogin();
            res.cookie(OAUTH_COOKIE, cookieValue, { ...oauthOptions, maxAge: OAUTH_COOKIE_MAX_AGE_MS });
            res.redirect(302, url);
        },

        // Every failure goes to the same place, with no hint of the reason
        async callback(req, res) {
            const { code, state, error } = req.valid.query;
            if (error || !code || !state) return res.redirect(LOGIN_FAILED);
            try {
                const result = await authService.finishLogin({ code, state, oauthCookie: req.cookies?.[OAUTH_COOKIE] });
                if (!result) return res.redirect(LOGIN_FAILED);
                res.cookie(SESSION_COOKIE, result.sessionId, { ...sessionOptions, maxAge: result.maxAgeMs });
                res.redirect("/account");
            } catch (err) {
                // anything that is not a GitHub failure is ours: the error handler answers 500
                if (err.githubStatus === undefined) throw err;
                // generic message + HTTP status only: never the error object (it could carry request data)
                logger.warn(err.githubStatus ? `GitHub login failed (HTTP ${err.githubStatus})` : "GitHub login failed");
                res.redirect(LOGIN_FAILED);
            }
        },

        // Validation problems of the callback query are not shown either: same redirect
        callbackQueryError(err, req, res, next) {
            if (err.status !== 400) return next(err);
            res.redirect(LOGIN_FAILED);
        },

        me(req, res) {
            // requireUser (in the route) already answered 401 when there is no session
            const { id, login, avatarUrl, role } = req.user;
            res.json({ id, login, avatarUrl, role });
        },

        async logout(req, res) {
            await authService.logout(req.sessionIdHash);
            res.clearCookie(SESSION_COOKIE, sessionOptions);
            res.status(204).end();
        },

        async deleteAccount(req, res) {
            await authService.deleteAccount(req.user.id);
            res.clearCookie(SESSION_COOKIE, sessionOptions);
            res.status(204).end();
        },
    };
}
