import { USER_AGENT } from "../scripts/scrap/fetchVolumesHtml.js";

const AUTHORIZE_URL = "https://github.com/login/oauth/authorize";
const TOKEN_URL = "https://github.com/login/oauth/access_token";
const API_URL = "https://api.github.com";
const TIMEOUT_MS = 10_000;

// Error without secrets: the message is fixed and only the HTTP status (if any) is kept. It is never an HTTP
// answer for our clients, so it uses `githubStatus` and not `status`.
function githubError(message, githubStatus) {
    const err = new Error(message);
    err.githubStatus = githubStatus ?? null;
    return err;
}

// Minimal GitHub OAuth client. No scopes are requested: the token can only read the public profile.
// `fetchImpl` is injected so tests never reach GitHub. Codes, tokens and the secret never go to a log or an error.
export function createGithubClient({ clientId, clientSecret, callbackUrl, fetchImpl = fetch, logger = console }) {
    // fetch that turns network failures into a generic error (the original one is dropped on purpose)
    async function request(url, options, failureMessage) {
        try {
            return await fetchImpl(url, { ...options, signal: AbortSignal.timeout(TIMEOUT_MS) });
        } catch {
            throw githubError(failureMessage);
        }
    }

    return {
        authorizeUrl({ state, codeChallenge }) {
            const url = new URL(AUTHORIZE_URL);
            // deliberately no `scope` parameter
            url.search = new URLSearchParams({
                client_id: clientId,
                redirect_uri: callbackUrl,
                state,
                code_challenge: codeChallenge,
                code_challenge_method: "S256",
            });
            return url.toString();
        },

        // Returns only the access token: refresh_token, expires_in, etc. of the answer are ignored
        async exchangeCode({ code, codeVerifier }) {
            const response = await request(TOKEN_URL, {
                method: "POST",
                headers: { accept: "application/json", "content-type": "application/json", "user-agent": USER_AGENT },
                body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, code, redirect_uri: callbackUrl, code_verifier: codeVerifier }),
            }, "GitHub token exchange failed");
            if (!response.ok) throw githubError("GitHub token exchange failed", response.status);
            const data = await response.json().catch(() => null);
            // GitHub answers 200 with { error } for a bad or reused code
            if (!data || typeof data.access_token !== "string" || !data.access_token) {
                throw githubError("GitHub token exchange failed", response.status);
            }
            return data.access_token;
        },

        async fetchProfile(token) {
            const response = await request(`${API_URL}/user`, {
                headers: {
                    authorization: `Bearer ${token}`,
                    accept: "application/vnd.github+json",
                    "x-github-api-version": "2022-11-28",
                    "user-agent": USER_AGENT,
                },
            }, "GitHub profile request failed");
            if (!response.ok) throw githubError("GitHub profile request failed", response.status);
            const profile = await response.json().catch(() => null);
            if (!profile || !Number.isSafeInteger(profile.id) || profile.id <= 0) throw githubError("GitHub profile is invalid", response.status);
            if (typeof profile.login !== "string" || !profile.login.trim()) throw githubError("GitHub profile is invalid", response.status);
            return {
                githubId: profile.id,
                login: profile.login,
                avatarUrl: typeof profile.avatar_url === "string" && profile.avatar_url ? profile.avatar_url : null,
            };
        },

        // Best effort: the token is useless after the profile was read. Never throws; logs only the HTTP status.
        async revokeToken(token) {
            try {
                const basic = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
                const response = await request(`${API_URL}/applications/${encodeURIComponent(clientId)}/token`, {
                    method: "DELETE",
                    headers: {
                        authorization: `Basic ${basic}`,
                        accept: "application/vnd.github+json",
                        "content-type": "application/json",
                        "x-github-api-version": "2022-11-28",
                        "user-agent": USER_AGENT,
                    },
                    body: JSON.stringify({ access_token: token }),
                }, "GitHub token revoke failed");
                // 204 = revoked
                if (response.status !== 204) logger.warn(`GitHub token revoke failed (HTTP ${response.status})`);
            } catch {
                logger.warn("GitHub token revoke failed");
            }
        },
    };
}
