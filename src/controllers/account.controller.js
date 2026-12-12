// /account/keys: reads req.user (set by loadSession + requireUser) and req.valid, calls the service, writes the response.
export function createAccountController({ apiKeysService }) {
    return {
        async listKeys(req, res) {
            res.json({ keys: await apiKeysService.list(req.user.id) });
        },

        // The only response that carries the full key; it is not stored or logged anywhere
        async createKey(req, res) {
            const { id, name, prefix, createdAt, key } = await apiKeysService.create(req.user.id, req.valid.body.name);
            res.status(201).json({ id, name, prefix, createdAt, key });
        },

        async revokeKey(req, res) {
            await apiKeysService.revoke(req.valid.params.id, req.user.id);
            res.status(204).end();
        },
    };
}
