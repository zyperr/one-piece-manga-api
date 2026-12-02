// Error with an HTTP status: the error middleware uses it to build the response
export function httpError(status, message) {
    const err = new Error(message);
    err.status = status;
    return err;
}
