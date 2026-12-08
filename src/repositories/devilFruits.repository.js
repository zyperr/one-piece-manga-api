// Same shape as the PostgreSQL repository: only the public fields (ImageFile / FormFiles are scraper leftovers)
function toFruit(fruit) {
    return {
        id: fruit.id,
        Name: fruit.Name,
        JapaneseName: fruit.JapaneseName ?? null,
        EnglishName: fruit.EnglishName ?? null,
        Meaning: fruit.Meaning ?? null,
        Type: fruit.Type ?? null,
        SubType: fruit.SubType ?? null,
        DebutChapter: fruit.DebutChapter,
        DebutEpisode: fruit.DebutEpisode ?? null,
        FruitDebutChapter: fruit.FruitDebutChapter ?? null,
        Image: fruit.Image ?? null,
        Forms: (fruit.Forms ?? []).map((form) => ({ Name: form.Name, Image: form.Image ?? null })),
        Users: (fruit.Users ?? []).map((user) => ({
            Name: user.Name,
            CharacterId: user.CharacterId ?? null,
            Current: Boolean(user.Current),
            Note: user.Note ?? null,
        })),
    };
}

// Data access for the Devil Fruits (data/data.json -> DevilFruits)
export function createDevilFruitsRepository(store) {
    return {
        async findAll() {
            const document = await store.read();
            return (document.DevilFruits ?? []).map(toFruit).sort((a, b) => a.Name.localeCompare(b.Name));
        },

        async findById(id) {
            const document = await store.read();
            const fruit = (document.DevilFruits ?? []).find((item) => item.id === id);
            return fruit ? toFruit(fruit) : undefined;
        },
    };
}
