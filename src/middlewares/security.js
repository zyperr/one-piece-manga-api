import helmet from "helmet";
import cors from "cors";

// Only external image host allowed: GitHub avatars shown in /account
const AVATAR_HOST = "https://avatars.githubusercontent.com";

// Security headers for every response. Same-origin resource policy would make browsers block
// our images and JSON on other sites, so it is relaxed to cross-origin (the API is public).
// helmet's default CSP is kept; the only change is that images may also come from GitHub's avatar host.
export function securityHeaders() {
    const defaults = helmet.contentSecurityPolicy.getDefaultDirectives();
    return helmet({
        crossOriginResourcePolicy: { policy: "cross-origin" },
        contentSecurityPolicy: { directives: { ...defaults, "img-src": [...defaults["img-src"], AVATAR_HOST] } },
    });
}

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

// Open CORS but only for reads: write endpoints are not enabled for other origins
// (to be reviewed together with authentication).
export function readOnlyCors() {
    const readCors = cors({ origin: "*", methods: ["GET", "HEAD", "OPTIONS"] });
    // `methods` only limits the preflight: other methods must not get the CORS headers at all
    return (req, res, next) => (READ_METHODS.has(req.method) ? readCors(req, res, next) : next());
}
