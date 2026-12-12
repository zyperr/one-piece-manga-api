import { pkceChallenge, randomToken, safeEqual, sha256Hex } from "../utils/authCrypto.js";

const DAY_MS = 24 * 60 * 60 * 1000;

// Login with GitHub (OAuth + PKCE) and sessions. It does not know Express or where things are stored.
// GitHub failures are thrown as errors with `githubStatus`; an invalid state/cookie returns undefined.
export function createAuthService({ githubClient, usersRepository, sessionsRepository, authConfig, now = () => new Date() }) {
    return {
        // The URL to send the person to and the value of the short-lived op_oauth cookie ("<state>.<verifier>")
        startLogin() {
            const state = randomToken();
            const codeVerifier = randomToken();
            return {
                url: githubClient.authorizeUrl({ state, codeChallenge: pkceChallenge(codeVerifier) }),
                cookieValue: `${state}.${codeVerifier}`,
            };
        },

        async finishLogin({ code, state, oauthCookie }) {
            if (typeof oauthCookie !== "string") return undefined;
            const parts = oauthCookie.split(".");
            if (parts.length !== 2 || !parts[0] || !parts[1]) return undefined;
            const [expectedState, codeVerifier] = parts;
            if (!safeEqual(state, expectedState)) return undefined;

            const token = await githubClient.exchangeCode({ code, codeVerifier });
            let profile;
            try {
                profile = await githubClient.fetchProfile(token);
            } finally {
                // the token is only needed once: revoke it without waiting (revokeToken never throws; the catch is a safety net)
                githubClient.revokeToken(token).catch(() => {});
            }

            const role = authConfig.adminGithubIds.includes(profile.githubId) ? "admin" : "user";
            const user = await usersRepository.upsertFromGithub({ githubId: profile.githubId, login: profile.login, avatarUrl: profile.avatarUrl, role });
            await sessionsRepository.deleteExpiredForUser(user.id);

            const sessionId = randomToken();
            const maxAgeMs = authConfig.sessionTtlDays * DAY_MS;
            // only the hash is stored: the identifier itself lives in the person's cookie
            await sessionsRepository.create({ idHash: sha256Hex(sessionId), userId: user.id, expiresAt: new Date(now().getTime() + maxAgeMs) });
            return { sessionId, maxAgeMs };
        },

        async logout(idHash) {
            if (idHash) await sessionsRepository.delete(idHash);
        },

        // Sessions go with the user (ON DELETE CASCADE)
        async deleteAccount(userId) {
            await usersRepository.deleteById(userId);
        },
    };
}
