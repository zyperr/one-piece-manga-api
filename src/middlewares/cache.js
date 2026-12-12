// Cache-Control of a successful public read (also used by GET /openapi.json, which sets it by itself)
export const publicCacheControl = (maxAge) => `public, max-age=${maxAge}, stale-while-revalidate=86400`;

// Cache-Control is decided when the headers are written, from the final status code:
// only successful reads of /api/v1/v1 are cacheable, everything else (errors, writes, /health, /) is not.
// Express' weak ETag stays on, so clients can also revalidate with If-None-Match (304).
export function cacheControl({ maxAge }) {
    const cacheable = publicCacheControl(maxAge);

    return (req, res, next) => {
        // read now: nested routers strip their prefix from req.path while they run
        const isApi = req.path === "/api/v1" || req.path.startsWith("/api/v1/");
        const isRead = req.method === "GET" || req.method === "HEAD";
        const writeHead = res.writeHead;
        res.writeHead = function (statusCode, ...args) {
            if (!res.getHeader("Cache-Control")) {
                // 304 answers a conditional request for a response that was cacheable
                const isSuccess = (statusCode >= 200 && statusCode < 300) || statusCode === 304;
                res.setHeader("Cache-Control", isRead && isApi && isSuccess ? cacheable : "no-store");
            }
            return writeHead.call(this, statusCode, ...args);
        };
        next();
    };
}
