// Temporary diagnostic to measure TRUST_PROXY on the host (see docs/DEPLOY.md). Only mounted with DEBUG_IP=1.
// It answers what Express thinks of the connection; nothing here is logged.
export function createDebugController({ trustProxy }) {
    return {
        ip(req, res) {
            res.set("Cache-Control", "no-store");
            res.json({
                ip: req.ip,
                ips: req.ips,
                remoteAddress: req.socket.remoteAddress,
                xForwardedFor: req.get("x-forwarded-for") ?? null,
                trustProxy,
            });
        },
    };
}
