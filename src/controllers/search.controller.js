// Thin layer: reads the (already validated) request, calls the service, writes the response
export function createSearchController({ searchService }) {
    return {
        async search(req, res) {
            res.json(await searchService.search(req.valid.query));
        },
    };
}
