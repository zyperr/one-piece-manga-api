// Data access for the manga characters with bounties (data/data.json -> Characters, written by `pnpm scrap:characters`)
export function createCharactersRepository(store) {
    const load = async () => (await store.read()).Characters ?? [];

    return {
        async findAll() {
            return [...(await load())].sort((a, b) => a.Name.localeCompare(b.Name));
        },

        async findById(id) {
            return (await load()).find((item) => item.id === id);
        },
    };
}
