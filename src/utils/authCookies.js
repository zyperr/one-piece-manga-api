// Names and attributes of the two auth cookies, shared by the middleware and the controller.
// Clearing a cookie needs the same path/flags it was set with, so they live in one place.
export const SESSION_COOKIE = "op_session";
export const OAUTH_COOKIE = "op_oauth";
export const OAUTH_COOKIE_PATH = "/auth/github/callback";
export const OAUTH_COOKIE_MAX_AGE_MS = 10 * 60 * 1000;

export const sessionCookieOptions = (secure) => ({ httpOnly: true, sameSite: "lax", secure, path: "/" });
export const oauthCookieOptions = (secure) => ({ httpOnly: true, sameSite: "lax", secure, path: OAUTH_COOKIE_PATH });
