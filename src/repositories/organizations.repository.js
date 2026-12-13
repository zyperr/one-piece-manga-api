// Same shape as the PostgreSQL repository: the public fields with the member counts, without the Members list.
// Members whose character is not in the document are not counted: the seed skips them too, so both modes agree.
function toOrganization(organization, characterIds) {
    const members = (organization.Members ?? []).filter((member) => characterIds.has(member.CharacterId));
    return {
        id: organization.id,
        Name: organization.Name,
        Kind: organization.Kind,
        JapaneseName: organization.JapaneseName ?? null,
        RomanizedName: organization.RomanizedName ?? null,
        EnglishName: organization.EnglishName ?? null,
        DebutChapter: organization.DebutChapter,
        DebutEpisode: organization.DebutEpisode ?? null,
        Status: organization.Status ?? null,
        Occupation: organization.Occupation ?? null,
        Residency: organization.Residency ?? null,
        TotalBounty: organization.TotalBounty ?? null,
        TotalBountyAtLeast: Boolean(organization.TotalBountyAtLeast),
        Image: organization.Image ?? null,
        OtherImages: (organization.OtherImages ?? []).map((other) => ({ Caption: other.Caption ?? null, Image: other.Image })),
        Ships: organization.Ships ?? [],
        Leaders: (organization.Leaders ?? []).map((leader) => ({
            Name: leader.Name,
            CharacterId: leader.CharacterId ?? null,
            Role: leader.Role ?? null,
            Current: Boolean(leader.Current),
        })),
        Affiliations: (organization.Affiliations ?? []).map((item) => ({
            Name: item.Name,
            OrganizationId: item.OrganizationId ?? null,
            Current: Boolean(item.Current),
        })),
        MemberCount: members.length,
        CurrentMemberCount: members.filter((member) => member.Current).length,
    };
}

const characterIdsOf = (document) => new Set((document.Characters ?? []).map((character) => character.id));

// Data access for the crews and organizations (data/data.json -> Organizations)
export function createOrganizationsRepository(store) {
    return {
        async findAll() {
            const document = await store.read();
            const characterIds = characterIdsOf(document);
            return (document.Organizations ?? []).map((organization) => toOrganization(organization, characterIds)).sort((a, b) => a.Name.localeCompare(b.Name));
        },

        async findById(id) {
            const document = await store.read();
            const organization = (document.Organizations ?? []).find((item) => item.id === id);
            return organization ? toOrganization(organization, characterIdsOf(document)) : undefined;
        },
    };
}
