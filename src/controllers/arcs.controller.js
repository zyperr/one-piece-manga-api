// Thin layer: reads the (already validated) request, calls the service, writes the response
export function createArcsController({ arcsService, chaptersService, charactersService }) {
    return {
        async list(req, res) {
            res.json(await arcsService.list(req.valid.query));
        },

        async getById(req, res) {
            res.json(await arcsService.getById(req.valid.params.id));
        },

        // the chapters of the arc: same listing as GET /api/v1/chapters?arc=
        async chapters(req, res) {
            res.json(await chaptersService.list({ ...req.valid.query, arc: req.valid.params.id }));
        },

        // the characters that debut in the arc: same listing as GET /api/v1/characters?arc=
        async characters(req, res) {
            res.json(await charactersService.list({ ...req.valid.query, arc: req.valid.params.id }));
        },
    };
}
