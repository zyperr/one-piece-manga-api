// Thin layer: reads the (already validated) request, calls the service, writes the response
export function createCharactersController({ charactersService }) {
    return {
        async list(req, res) {
            res.json(await charactersService.list(req.valid.query));
        },

        async getById(req, res) {
            res.json(await charactersService.getById(req.valid.params.id));
        },
    };
}
