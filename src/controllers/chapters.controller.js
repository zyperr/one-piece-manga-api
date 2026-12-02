import { validationResult } from "express-validator";

// Thin layer: reads the request, calls the service, writes the response
export function createChaptersController({ chaptersService }) {
    return {
        async list(req, res) {
            // validate the query BEFORE touching the data
            const errors = validationResult(req);
            if (!errors.isEmpty()) {
                return res.status(400).json({ errors: errors.array() });
            }
            const { page, perPage, volume } = req.query;
            res.json(await chaptersService.list({ page, perPage, volume }));
        },

        async getById(req, res) {
            res.json(await chaptersService.getById(req.params.id));
        },

        async create(req, res) {
            const chapter = await chaptersService.create(req.body, req.file);
            res.status(201).json(chapter);
        },
    };
}
