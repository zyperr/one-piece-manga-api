import multer from "multer";

export function notFound(req, res) {
    res.status(404).json({ error: "Route not found" });
}

// Central error handler (must be the last middleware)
export function errorHandler(err, req, res, next) {
    if (res.headersSent) {
        return next(err);
    }
    let status = err.status || err.statusCode || 500;
    if (err instanceof multer.MulterError) {
        status = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
    }
    if (status >= 500 && status !== 503) {
        console.error(err);
    }
    const body = { error: status === 500 ? "Internal server error" : err.message };
    if (err.details) body.errors = err.details;
    res.status(status).json(body);
}
