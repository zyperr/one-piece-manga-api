import { test } from "node:test";
import assert from "node:assert/strict";
import {
    chapterToRow,
    rowToChapter,
    volumeToRow,
    rowToVolume,
    arcToRow,
    rowToArc,
    characterToRow,
    rowToCharacter,
    fruitToRow,
    rowToFruit,
    fruitUserToRow,
    rowToFruitUser,
    organizationToRow,
    rowToOrganization,
    organizationMemberToRow,
    rowToOrganizationMember,
    rowToUser,
} from "../src/db/rows.js";

test("chapterToRow / rowToChapter round-trips full and minimal chapters", () => {
    const full = {
        id: "60b68216-475d-4752-a278-32e069ac86a0",
        Text: "Romance Dawn",
        Chapter: 1,
        Volume: 1,
        CoverCharacters: ["Monkey D. Luffy"],
        TotalPagesPerVolume: 216,
        VolumeTitle: "Romance Dawn",
        TextJapanese: "ROMANCE DAWN",
        TextRomaji: "Romansu Dōn",
        Cover: "https://img.example/1.png",
        ShortSummary: "Summary",
        CoverPageInfo: "Color spread",
        coverChapter: "https://img.example/c1.png",
    };
    assert.deepEqual(rowToChapter(chapterToRow(full)), full);

    const minimal = {
        id: "60b68216-475d-4752-a278-32e069ac86a1",
        Text: "New",
        Chapter: 2,
        Volume: 1,
        CoverCharacters: [],
        TotalPagesPerVolume: 200,
        VolumeTitle: "Romance Dawn",
        TextJapanese: null,
        TextRomaji: null,
    };
    assert.deepEqual(rowToChapter(chapterToRow(minimal)), minimal);
});

test("volumeToRow / rowToVolume round-trips including null US edition and empty arrays", () => {
    const volume = {
        Volume: 116,
        Japan: { Title: "JP", ReleaseDate: "2026-01-01", Pages: 208, Isbn: "123" },
        US: null,
        CoverCharacters: [],
        Chapters: [],
    };
    assert.deepEqual(rowToVolume(volumeToRow(volume)), volume);
});

test("arcToRow / rowToArc round-trips including ongoing arc (ChapterEnd: null)", () => {
    const ongoing = {
        id: "elbaph",
        Arc: "Elbaph Arc",
        Saga: "Final",
        ChapterStart: 1126,
        ChapterEnd: null,
        VolumeStart: 111,
        VolumeEnd: null,
        EpisodeStart: null,
        EpisodeEnd: null,
        EpisodeNotes: null,
        Summary: null,
        KeyPlotPoints: null,
    };
    assert.deepEqual(rowToArc(arcToRow(ongoing)), ongoing);
});

test("characterToRow / rowToCharacter round-trips with bigint/numeric strings, nulls and empty arrays", () => {
    const character = {
        id: "monkey-d-luffy",
        Name: "Monkey D. Luffy",
        JapaneseName: "モンキー・D・ルフィ",
        RomanizedName: "Monkī Dī Rufi",
        Epithet: "Straw Hat Luffy",
        Alias: [],
        HasBounty: true,
        Bounty: 3000000000,
        BountyAtLeast: false,
        BountyStars: null,
        Status: "Alive",
        Age: 19,
        Birthday: "May 5th",
        HeightCm: 174.5,
        Origin: null,
        Affiliations: ["Straw Hat Pirates"],
        Occupations: [],
        DebutChapter: 1,
        DebutEpisode: 1,
    };
    const row = characterToRow(character);
    assert.deepEqual(rowToCharacter(row), character);

    // pg returns bigint and numeric columns as strings
    assert.deepEqual(rowToCharacter({ ...row, bounty: "3000000000", height_cm: "174.5" }), character);

    // HasBounty distinguishes an unknown bounty from no bounty at all
    const unknownBounty = { ...character, HasBounty: true, Bounty: null };
    assert.deepEqual(rowToCharacter(characterToRow(unknownBounty)), unknownBounty);
    const noBounty = { ...character, HasBounty: false, Bounty: null };
    assert.deepEqual(rowToCharacter(characterToRow(noBounty)), noBounty);
    assert.equal(characterToRow(noBounty).has_bounty, false);
    // Documents scraped before HasBounty existed infer it from the amount
    const { HasBounty, ...legacy } = character;
    assert.equal(characterToRow(legacy).has_bounty, true);
});

test("fruitToRow / rowToFruit and fruitUserToRow / rowToFruitUser round-trip", () => {
    const fruit = {
        id: "mera-mera-no-mi",
        Name: "Mera Mera no Mi",
        JapaneseName: null,
        EnglishName: "Flame-Flame Fruit",
        Meaning: null,
        Type: "Logia",
        SubType: null,
        DebutChapter: 158,
        DebutEpisode: 94,
        FruitDebutChapter: null,
        Image: "https://res.cloudinary.com/demo/image/upload/v1/devil-fruits/mera-mera-no-mi.png",
        Forms: [{ Name: "Beast Form", Image: "https://res.cloudinary.com/demo/image/upload/v1/devil-fruits/mera-beast-form.png" }],
        Users: [
            { Name: "Sabo", CharacterId: "sabo", Current: true, Note: null },
            { Name: "A certain doctor", CharacterId: null, Current: false, Note: "former" },
        ],
    };
    const userRows = fruit.Users.map((u, i) => fruitUserToRow(fruit.id, u, i));
    assert.deepEqual(userRows.map(rowToFruitUser), fruit.Users);
    assert.deepEqual(rowToFruit(fruitToRow(fruit), userRows), fruit);
});

test("fruitToRow stores Forms as JSON text and defaults a fruit without images; ImageFile and FormFiles stay out", () => {
    const row = fruitToRow({ id: "x", Name: "X", DebutChapter: 1, ImageFile: "X.png", FormFiles: [{ Name: "A", File: "A.png" }] });
    assert.equal(row.image, null);
    assert.equal(row.forms, "[]");
    assert.equal("ImageFile" in row || "FormFiles" in row || "image_file" in row, false);
    const fruit = rowToFruit({ id: "x", name: "X", debut_chapter: 1, image: null, forms: [{ Name: "A", Image: "u" }] });
    assert.deepEqual(fruit.Forms, [{ Name: "A", Image: "u" }]);
    assert.equal(fruit.Image, null);
    assert.deepEqual(rowToFruit({ id: "x", name: "X", debut_chapter: 1 }).Forms, []);
});

const warlords = {
    id: "seven-warlords-of-the-sea",
    Name: "Seven Warlords of the Sea",
    Kind: "organization",
    JapaneseName: "王下七武海",
    RomanizedName: "Ōka Shichibukai",
    EnglishName: "Seven Warlords of the Sea",
    DebutChapter: 49,
    DebutEpisode: 23,
    Status: "Disbanded",
    Occupation: "Sanctioned Privateers",
    Residency: null,
    TotalBounty: 871000000,
    TotalBountyAtLeast: true,
    Image: "https://res.cloudinary.com/demo/image/upload/v1/organizations/seven-warlords-of-the-sea.png",
    OtherImages: [{ Caption: "Former Jolly Roger", Image: "https://res.cloudinary.com/demo/image/upload/v1/organizations/seven-warlords-of-the-sea-former-jolly-roger.png" }],
    Ships: ["Going Merry"],
    Leaders: [{ Name: "Crocodile", CharacterId: "crocodile", Role: "Leader", Current: false }],
    Affiliations: [{ Name: "World Government", OrganizationId: "world-government", Current: false }],
};

test("organizationToRow / rowToOrganization round-trips with jsonb as text and bigint as string", () => {
    const row = organizationToRow({ ...warlords, Members: [{ CharacterId: "crocodile", Current: false, Note: "former" }] });
    assert.equal("Members" in row, false);
    assert.equal(row.total_bounty, 871000000);
    assert.equal(row.total_bounty_at_least, true);
    // pg would send a JS array as a Postgres array: jsonb needs the JSON text
    for (const column of ["other_images", "ships", "leaders", "affiliations"]) assert.equal(typeof row[column], "string", column);
    assert.deepEqual(rowToOrganization(row), warlords);

    // pg returns bigint as string and jsonb already parsed
    const fromPg = { ...row, total_bounty: "871000000", other_images: JSON.parse(row.other_images), ships: JSON.parse(row.ships), leaders: JSON.parse(row.leaders), affiliations: JSON.parse(row.affiliations) };
    assert.deepEqual(rowToOrganization(fromPg), warlords);
});

test("organizationToRow defaults a minimal organization and keeps only the known fields of leaders and affiliations", () => {
    const row = organizationToRow({ id: "x", Name: "X", Kind: "crew", DebutChapter: 1, Leaders: [{ Name: "A", Extra: 1 }], Affiliations: [{ Name: "B" }] });
    assert.equal(row.total_bounty, null);
    assert.equal(row.total_bounty_at_least, false);
    assert.equal(row.ships, "[]");
    assert.equal(row.image, null);
    assert.equal(row.other_images, "[]");
    assert.equal("ImageFile" in row || "OtherImageFiles" in row || "image_file" in row, false);
    assert.equal(row.leaders, JSON.stringify([{ Name: "A", CharacterId: null, Role: null, Current: false }]));
    assert.equal(row.affiliations, JSON.stringify([{ Name: "B", OrganizationId: null, Current: false }]));
    const organization = rowToOrganization({ id: "x", name: "X", kind: "crew", debut_chapter: 1 });
    assert.deepEqual(organization.Ships, []);
    assert.equal(organization.Image, null);
    assert.deepEqual(organization.OtherImages, []);
    assert.deepEqual(organization.Leaders, []);
    assert.equal(organization.TotalBounty, null);
    assert.equal(organization.TotalBountyAtLeast, false);
    assert.equal(organization.Status, null);
});

test("organizationMemberToRow / rowToOrganizationMember round-trip", () => {
    for (const member of [{ CharacterId: "crocodile", Current: false, Note: "former" }, { CharacterId: "luffy", Current: true, Note: null }]) {
        const row = organizationMemberToRow("seven-warlords-of-the-sea", member);
        assert.equal(row.organization_id, "seven-warlords-of-the-sea");
        assert.deepEqual(rowToOrganizationMember(row), member);
    }
});

test("rowToUser exposes only id, login, avatarUrl and role (null avatar kept as null)", () => {
    const row = { id: "u-1", github_id: "583231", login: "octocat", avatar_url: null, role: "admin", created_at: new Date(), last_login_at: new Date() };
    assert.deepEqual(rowToUser(row), { id: "u-1", login: "octocat", avatarUrl: null, role: "admin" });
    assert.equal(rowToUser({ ...row, avatar_url: "https://avatars.example/1" }).avatarUrl, "https://avatars.example/1");
});
