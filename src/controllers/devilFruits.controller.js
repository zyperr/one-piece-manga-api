// Thin layer: reads the (already validated) request, calls the service, writes the response
export function createDevilFruitsController({ devilFruitsService }) {
    return {
        async list(req, res) {
            res.json(await devilFruitsService.list(req.valid.query));
        },

        async getById(req, res) {
            res.json(await devilFruitsService.getById(req.valid.params.id));
        },
    };
}
