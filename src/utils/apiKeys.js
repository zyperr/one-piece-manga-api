import { createHmac } from "node:crypto";
import { randomToken } from "./authCrypto.js";

const KEY_PREFIX = "op_live_";
const PREFIX_RANDOM_CHARS = 6;

// op_live_ + 32 random bytes (43 base64url characters). `prefix` is the part that is safe to show later.
export function generateApiKey() {
    const random = randomToken(32);
    return { key: `${KEY_PREFIX}${random}`, prefix: `${KEY_PREFIX}${random.slice(0, PREFIX_RANDOM_CHARS)}` };
}

// What the database stores instead of the key: HMAC-SHA256(pepper, key) in hex
export const hashApiKey = (key, pepper) => createHmac("sha256", pepper).update(key).digest("hex");

// Cheap format check before touching the database (also keeps junk out of the queries)
export const isWellFormedApiKey = (key) => typeof key === "string" && /^op_live_[A-Za-z0-9_-]{43}$/.test(key);
