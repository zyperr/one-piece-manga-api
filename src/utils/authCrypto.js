import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

// Random value for state, PKCE verifiers and session identifiers (base64url, no padding)
export const randomToken = (bytes = 32) => randomBytes(bytes).toString("base64url");

// PKCE (RFC 7636, method S256): base64url(SHA-256(verifier))
export const pkceChallenge = (verifier) => createHash("sha256").update(verifier).digest("base64url");

// What the database stores instead of a session identifier
export const sha256Hex = (value) => createHash("sha256").update(value).digest("hex");

// Constant-time comparison of two strings; false (never throws) when they are not strings or differ in length
export function safeEqual(a, b) {
    if (typeof a !== "string" || typeof b !== "string") return false;
    const left = Buffer.from(a);
    const right = Buffer.from(b);
    if (left.length !== right.length) return false;
    return timingSafeEqual(left, right);
}
