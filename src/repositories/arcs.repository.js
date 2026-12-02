// Data access for the story arcs (data/data.json -> Arcs, written by `pnpm scrap:arcs`)
export function createArcsRepository(store) {
    const load = async () => (await store.read()).Arcs ?? [];

    return {
        // in story order
        async findAll() {
            return [...(await load())].sort((a, b) => a.ChapterStart - b.ChapterStart);
        },

        async findById(id) {
            return (await load()).find((item) => item.id === id);
        },
    };
}
