// Data access for the volumes (data/data.json -> Volumes, written by `pnpm scrap`)
export function createVolumesRepository(store) {
    const load = async () => (await store.read()).Volumes ?? [];

    return {
        // sorted by number
        async findAll() {
            return [...(await load())].sort((a, b) => a.Volume - b.Volume);
        },

        async findByNumber(number) {
            return (await load()).find((item) => item.Volume === number);
        },
    };
}
