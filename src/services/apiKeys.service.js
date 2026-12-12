import { generateApiKey, hashApiKey } from "../utils/apiKeys.js";
import { httpError } from "../utils/httpError.js";

export const MAX_ACTIVE_KEYS = 5;

// API keys of a user. It does not know Express or where the keys are stored. The full key only exists
// in the return value of `create` (which the controller sends once): only its HMAC is stored.
export function createApiKeysService({ apiKeysRepository, pepper, limit = MAX_ACTIVE_KEYS }) {
    return {
        list(userId) {
            return apiKeysRepository.listActive(userId);
        },

        async create(userId, name) {
            const { key, prefix } = generateApiKey();
            const created = await apiKeysRepository.createWithLimit({ userId, name, prefix, keyHash: hashApiKey(key, pepper) }, limit);
            if (!created) throw httpError(409, `API key limit reached (${limit})`);
            return { ...created, key };
        },

        // Someone else's, already revoked or unknown: all the same 404 (it does not reveal which keys exist)
        async revoke(id, userId) {
            if (!(await apiKeysRepository.revoke(id, userId))) throw httpError(404, "API key not found");
        },
    };
}
