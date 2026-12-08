function buildFruitsByCharacter(fruits = []) {
    const byCharacter = new Map();
    for (const fruit of fruits) {
        for (const user of fruit.Users ?? []) {
            if (!user.CharacterId) continue;
            if (!byCharacter.has(user.CharacterId)) byCharacter.set(user.CharacterId, []);
            byCharacter.get(user.CharacterId).push({
                id: fruit.id,
                Name: fruit.Name,
                EnglishName: fruit.EnglishName ?? null,
                Meaning: fruit.Meaning ?? null,
                Type: fruit.Type ?? null,
                SubType: fruit.SubType ?? null,
                Current: Boolean(user.Current),
            });
        }
    }
    for (const list of byCharacter.values()) {
        list.sort((a, b) => Number(b.Current) - Number(a.Current) || a.Name.localeCompare(b.Name));
    }
    return byCharacter;
}

function buildOrganizationsByCharacter(organizations = []) {
    const byCharacter = new Map();
    for (const organization of organizations) {
        for (const member of organization.Members ?? []) {
            if (!byCharacter.has(member.CharacterId)) byCharacter.set(member.CharacterId, []);
            byCharacter.get(member.CharacterId).push({
                id: organization.id,
                Name: organization.Name,
                Kind: organization.Kind,
                Current: Boolean(member.Current),
            });
        }
    }
    for (const list of byCharacter.values()) {
        list.sort((a, b) => Number(b.Current) - Number(a.Current) || a.Name.localeCompare(b.Name));
    }
    return byCharacter;
}

// Data access for the manga characters with bounties (data/data.json -> Characters + DevilFruits + Organizations)
export function createCharactersRepository(store) {
    return {
        async findAll() {
            const document = await store.read();
            const byCharacter = buildFruitsByCharacter(document.DevilFruits);
            const organizations = buildOrganizationsByCharacter(document.Organizations);
            return [...(document.Characters ?? [])]
                .sort((a, b) => a.Name.localeCompare(b.Name))
                .map((c) => ({ ...c, DevilFruits: byCharacter.get(c.id) ?? [], Organizations: organizations.get(c.id) ?? [] }));
        },

        async findById(id) {
            const document = await store.read();
            const character = (document.Characters ?? []).find((item) => item.id === id);
            if (!character) return undefined;
            const byCharacter = buildFruitsByCharacter(document.DevilFruits);
            const organizations = buildOrganizationsByCharacter(document.Organizations);
            return { ...character, DevilFruits: byCharacter.get(character.id) ?? [], Organizations: organizations.get(character.id) ?? [] };
        },
    };
}
