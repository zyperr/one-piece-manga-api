// Thin layer: reads the (already validated) request, calls the service, writes the response
export function createVolumesController({ volumesService }) {
    return {
        async list(req, res) {
            res.json(await volumesService.list(req.valid.query));
        },

        async getByNumber(req, res) {
            res.json(await volumesService.getByNumber(req.valid.params.number));
        },
    };
}
