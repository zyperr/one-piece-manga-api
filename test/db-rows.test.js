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
