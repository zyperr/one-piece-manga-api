// Limits high enough that the rate limiter never gets in the way of tests that are about something else.
// Tests of the limiter itself inject small ones (see rate-limit.test.js).
export const HIGH_LIMITS = { ip: 1_000_000, anonymous: 1_000_000, apiKey: 1_000_000, auth: 1_000_000 };
