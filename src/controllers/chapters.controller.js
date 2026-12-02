// Thin layer: reads the (already validated) request, calls the service, writes the response
export function createChaptersController({ chaptersService }) {
    return {
        async list(req, res) {
            res.json(await chaptersService.list(req.valid.query));
        },

        async getById(req, res) {
            res.json(await chaptersService.getById(req.params.id));
        },

        async create(req, res) {
            const chapter = await chaptersService.create(req.valid.body, req.file);
            res.status(201).json(chapter);
        },
    };
}
