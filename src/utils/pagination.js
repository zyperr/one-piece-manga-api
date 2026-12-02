import { httpError } from "./httpError.js";

const MAX_PER_PAGE = 10;

function pagination(data, page = 1, perPage = MAX_PER_PAGE) {
    if (perPage < 1 || perPage > MAX_PER_PAGE) {
        throw httpError(400, `perPage must be between 1 and ${MAX_PER_PAGE}`);
    }
    const pages = Math.max(1, Math.ceil(data.length / perPage));
    if (page < 1 || page > pages) {
        throw httpError(404, "Page not found");
    }
    const start = (page - 1) * perPage;
    const end = page * perPage;
    return {
        elements: data.slice(start, end),
        pages,
        itemPerPage: perPage,
        totalItems: data.length,
        currentPage: page
    };
}

export { pagination, MAX_PER_PAGE };
