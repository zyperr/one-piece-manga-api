// Pure row <-> domain object mappers shared between Postgres repositories and the seed script.

export function chapterToRow(chapter) {
    return {
        id: chapter.id,
        chapter: chapter.Chapter,
        volume: chapter.Volume,
        text: chapter.Text,
        text_japanese: chapter.TextJapanese ?? null,
        text_romaji: chapter.TextRomaji ?? null,
        cover_characters: chapter.CoverCharacters ?? [],
        total_pages_per_volume: chapter.TotalPagesPerVolume,
        volume_title: chapter.VolumeTitle,
        cover: chapter.Cover ?? null,
        short_summary: chapter.ShortSummary ?? null,
        cover_page_info: chapter.CoverPageInfo ?? null,
        cover_chapter: chapter.coverChapter ?? null,
    };
}

export function rowToChapter(row) {
    const chapter = {
        id: row.id,
        Text: row.text,
        Chapter: row.chapter,
        Volume: row.volume,
        CoverCharacters: row.cover_characters ?? [],
        TotalPagesPerVolume: row.total_pages_per_volume,
        VolumeTitle: row.volume_title,
        TextJapanese: row.text_japanese ?? null,
        TextRomaji: row.text_romaji ?? null,
    };
    if (row.cover != null) chapter.Cover = row.cover;
    if (row.short_summary != null) chapter.ShortSummary = row.short_summary;
    if (row.cover_page_info != null) chapter.CoverPageInfo = row.cover_page_info;
    if (row.cover_chapter != null) chapter.coverChapter = row.cover_chapter;
    return chapter;
}

export function volumeToRow(volume) {
    return {
        volume: volume.Volume,
        japan: volume.Japan ?? null,
        us: volume.US ?? null,
        cover_characters: volume.CoverCharacters ?? [],
        chapters: volume.Chapters ?? [],
    };
}

export function rowToVolume(row) {
    return {
        Volume: row.volume,
        Japan: row.japan ?? null,
        US: row.us ?? null,
        CoverCharacters: row.cover_characters ?? [],
        Chapters: row.chapters ?? [],
    };
}

export function arcToRow(arc) {
    return {
        id: arc.id,
        arc: arc.Arc,
        saga: arc.Saga ?? null,
        chapter_start: arc.ChapterStart,
        chapter_end: arc.ChapterEnd ?? null,
        volume_start: arc.VolumeStart ?? null,
        volume_end: arc.VolumeEnd ?? null,
        episode_start: arc.EpisodeStart ?? null,
        episode_end: arc.EpisodeEnd ?? null,
        episode_notes: arc.EpisodeNotes ?? null,
        summary: arc.Summary ?? null,
        key_plot_points: arc.KeyPlotPoints ?? null,
    };
}

export function rowToArc(row) {
    return {
        id: row.id,
        Arc: row.arc,
        Saga: row.saga ?? null,
        ChapterStart: row.chapter_start,
        ChapterEnd: row.chapter_end ?? null,
        VolumeStart: row.volume_start ?? null,
        VolumeEnd: row.volume_end ?? null,
        EpisodeStart: row.episode_start ?? null,
        EpisodeEnd: row.episode_end ?? null,
        EpisodeNotes: row.episode_notes ?? null,
        Summary: row.summary ?? null,
        KeyPlotPoints: row.key_plot_points ?? null,
    };
}

export function characterToRow(character) {
    return {
        id: character.id,
        name: character.Name,
        japanese_name: character.JapaneseName ?? null,
        romanized_name: character.RomanizedName ?? null,
        epithet: character.Epithet ?? null,
        alias: character.Alias ?? [],
        // Documents scraped before HasBounty existed: a bounty amount implies it
        has_bounty: character.HasBounty ?? character.Bounty != null,
        bounty: character.Bounty ?? null,
        bounty_at_least: Boolean(character.BountyAtLeast),
        bounty_stars: character.BountyStars ?? null,
        status: character.Status,
        age: character.Age ?? null,
        birthday: character.Birthday ?? null,
        height_cm: character.HeightCm ?? null,
        origin: character.Origin ?? null,
        affiliations: character.Affiliations ?? [],
        occupations: character.Occupations ?? [],
        debut_chapter: character.DebutChapter,
        debut_episode: character.DebutEpisode ?? null,
    };
}

export function rowToCharacter(row) {
    return {
        id: row.id,
        Name: row.name,
        JapaneseName: row.japanese_name ?? null,
        RomanizedName: row.romanized_name ?? null,
        Epithet: row.epithet ?? null,
        Alias: row.alias ?? [],
        HasBounty: Boolean(row.has_bounty),
        Bounty: row.bounty == null ? null : Number(row.bounty),
        BountyAtLeast: Boolean(row.bounty_at_least),
        BountyStars: row.bounty_stars ?? null,
        Status: row.status,
        Age: row.age ?? null,
        Birthday: row.birthday ?? null,
        HeightCm: row.height_cm == null ? null : Number(row.height_cm),
        Origin: row.origin ?? null,
        Affiliations: row.affiliations ?? [],
        Occupations: row.occupations ?? [],
        DebutChapter: row.debut_chapter,
        DebutEpisode: row.debut_episode ?? null,
    };
}

export function fruitToRow(fruit) {
    return {
        id: fruit.id,
        name: fruit.Name,
        japanese_name: fruit.JapaneseName ?? null,
        english_name: fruit.EnglishName ?? null,
        meaning: fruit.Meaning ?? null,
        type: fruit.Type ?? null,
        sub_type: fruit.SubType ?? null,
        debut_chapter: fruit.DebutChapter,
        debut_episode: fruit.DebutEpisode ?? null,
        fruit_debut_chapter: fruit.FruitDebutChapter ?? null,
        image: fruit.Image ?? null,
        // pg would send a JS array as a Postgres array: jsonb needs the JSON text
        forms: JSON.stringify(fruit.Forms ?? []),
    };
}

export function fruitUserToRow(fruitId, user, position) {
    return {
        devil_fruit_id: fruitId,
        name: user.Name,
        character_id: user.CharacterId ?? null,
        is_current: Boolean(user.Current),
        note: user.Note ?? null,
        position,
    };
}

export function rowToFruitUser(row) {
    return {
        Name: row.name,
        CharacterId: row.character_id ?? null,
        Current: Boolean(row.is_current),
        Note: row.note ?? null,
    };
}

export function rowToFruit(row, users = []) {
    return {
        id: row.id,
        Name: row.name,
        JapaneseName: row.japanese_name ?? null,
        EnglishName: row.english_name ?? null,
        Meaning: row.meaning ?? null,
        Type: row.type ?? null,
        SubType: row.sub_type ?? null,
        DebutChapter: row.debut_chapter,
        DebutEpisode: row.debut_episode ?? null,
        FruitDebutChapter: row.fruit_debut_chapter ?? null,
        Image: row.image ?? null,
        Forms: typeof row.forms === "string" ? JSON.parse(row.forms) : (row.forms ?? []),
        Users: users.map((user) => ("is_current" in user ? rowToFruitUser(user) : user)),
    };
}

// jsonb columns need the JSON text (pg would send a JS array as a Postgres array); pg returns them parsed
const parseJson = (value) => (typeof value === "string" ? JSON.parse(value) : (value ?? []));

export function organizationToRow(organization) {
    return {
        id: organization.id,
        name: organization.Name,
        kind: organization.Kind,
        japanese_name: organization.JapaneseName ?? null,
        romanized_name: organization.RomanizedName ?? null,
        english_name: organization.EnglishName ?? null,
        debut_chapter: organization.DebutChapter,
        debut_episode: organization.DebutEpisode ?? null,
        status: organization.Status ?? null,
        occupation: organization.Occupation ?? null,
        residency: organization.Residency ?? null,
        total_bounty: organization.TotalBounty ?? null,
        total_bounty_at_least: Boolean(organization.TotalBountyAtLeast),
        image: organization.Image ?? null,
        other_images: JSON.stringify(
            (organization.OtherImages ?? []).map((other) => ({ Caption: other.Caption ?? null, Image: other.Image }))
        ),
        ships: JSON.stringify(organization.Ships ?? []),
        leaders: JSON.stringify(
            (organization.Leaders ?? []).map((leader) => ({
                Name: leader.Name,
                CharacterId: leader.CharacterId ?? null,
                Role: leader.Role ?? null,
                Current: Boolean(leader.Current),
            }))
        ),
        affiliations: JSON.stringify(
            (organization.Affiliations ?? []).map((item) => ({
                Name: item.Name,
                OrganizationId: item.OrganizationId ?? null,
                Current: Boolean(item.Current),
            }))
        ),
    };
}

export function organizationMemberToRow(organizationId, member) {
    return {
        organization_id: organizationId,
        character_id: member.CharacterId,
        is_current: Boolean(member.Current),
        note: member.Note ?? null,
    };
}

export function rowToOrganizationMember(row) {
    return {
        CharacterId: row.character_id,
        Current: Boolean(row.is_current),
        Note: row.note ?? null,
    };
}

// Without Members: the repositories add the counts (or the members) they need
export function rowToOrganization(row) {
    return {
        id: row.id,
        Name: row.name,
        Kind: row.kind,
        JapaneseName: row.japanese_name ?? null,
        RomanizedName: row.romanized_name ?? null,
        EnglishName: row.english_name ?? null,
        DebutChapter: row.debut_chapter,
        DebutEpisode: row.debut_episode ?? null,
        Status: row.status ?? null,
        Occupation: row.occupation ?? null,
        Residency: row.residency ?? null,
        TotalBounty: row.total_bounty == null ? null : Number(row.total_bounty),
        TotalBountyAtLeast: Boolean(row.total_bounty_at_least),
        Image: row.image ?? null,
        OtherImages: parseJson(row.other_images),
        Ships: parseJson(row.ships),
        Leaders: parseJson(row.leaders),
        Affiliations: parseJson(row.affiliations),
    };
}

// Public shape of a user (what /auth/me returns): no github_id, no dates. Used by users and sessions repositories.
export function rowToUser(row) {
    return {
        id: row.id,
        login: row.login,
        avatarUrl: row.avatar_url ?? null,
        role: row.role,
    };
}
