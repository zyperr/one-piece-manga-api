// Thin layer: reads the (already validated) request, calls the service, writes the response
export function createOrganizationsController({ organizationsService, charactersService }) {
    return {
        async list(req, res) {
            res.json(await organizationsService.list(req.valid.query));
        },

        async getById(req, res) {
            res.json(await organizationsService.getById(req.valid.params.id));
        },

        // the members (current and former): same listing as GET /api/v1/characters?organization=
        async members(req, res) {
            res.json(await charactersService.list({ ...req.valid.query, organization: req.valid.params.id }));
        },
    };
}
