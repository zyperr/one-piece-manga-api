import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchInfoboxPages } from "../src/scripts/scrap/fetchCharacters.js";
import { infoboxImages } from "../src/scripts/scrap/normalizeCharacters.js";
import { parseFruitType, parseFruitEnglishName, parseFruitImages, normalizeDevilFruits, mergeFruitImages } from "../src/scripts/scrap/normalizeDevilFruits.js";

const page = (title, data) => ({ title, pageprops: { infoboxes: JSON.stringify([{ data }]) } });
const field = (source, value) => ({ type: "data", data: { source, value } });

const characters = [
    { id: "sabo", Name: "Sabo" },
    { id: "portgas-d-ace", Name: "Portgas D. Ace" },
    { id: "marshall-d-teach", Name: "Marshall D. Teach" },
    { id: "edward-newgate", Name: "Edward Newgate" },
    { id: "kaidou", Name: "Kaidou" },
    { id: "kouzuki-momonosuke", Name: "Kouzuki Momonosuke" },
];

test("parseFruitType separates base type and subtype", () => {
    assert.deepEqual(parseFruitType("Ancient Zoan"), { Type: "Zoan", SubType: "Ancient" });
    assert.deepEqual(parseFruitType("Special Paramecia"), { Type: "Paramecia", SubType: "Special" });
    assert.deepEqual(parseFruitType("Logia"), { Type: "Logia", SubType: null });
    assert.deepEqual(parseFruitType(""), { Type: null, SubType: null });
    assert.deepEqual(parseFruitType(null), { Type: null, SubType: null });
});

test("parseFruitEnglishName takes the first translation without parenthetical notes", () => {
    assert.equal(parseFruitEnglishName("Flame-Flame Fruit (VIZ, Funimation dub)"), "Flame-Flame Fruit");
    assert.equal(parseFruitEnglishName("Flame-Flame Fruit (VIZ);<br>Flare-Flare Fruit (4Kids)"), "Flame-Flame Fruit");
    assert.equal(parseFruitEnglishName(null), null);
});

test("normalizeDevilFruits links current and previous users, keeps notes and tracks unmatched users", () => {
    const mera = page("Mera Mera no Mi", [
        field("jname", "メラメラの実"),
        field("ename", "Flame-Flame Fruit (VIZ, Funimation dub)"),
        field("meaning", "Sound of fire burning"),
        field("type", "Logia"),
        field("first", "Chapter 158; Episode 94"),
        field("fruit", "Chapter 700"),
        field("user", "Sabo"),
        field("previous", "Portgas D. Ace"),
    ]);
    const gura = page("Gura Gura no Mi", [
        field("jname", "グラグラの実"),
        field("ename", "Tremor-Tremor Fruit"),
        field("meaning", "Sound of shaking"),
        field("type", "Paramecia"),
        field("first", "Chapter 552; Episode 461"),
        field("user", "Marshall D. Teach"),
        field("previous", "Edward Newgate"),
    ]);
    const uo = page("Uo Uo no Mi, Model: Seiryu", [
        field("type", "Mythical Zoan"),
        field("first", "Chapter 921"),
        field("user", "Kaidou (Natural)<br>Kouzuki Momonosuke (Artificial)"),
    ]);
    const doctorFruit = page("Shiku Shiku no Mi", [
        field("type", "Paramecia"),
        field("first", "Chapter 1063"),
        field("user", "≠Doc Q;<br>A certain doctor"),
        field("previous", "≠Doc Q"),
    ]);
    const movieFruit = page("Uta Uta no Mi", [
        field("type", "Paramecia"),
        field("first", "Film Red"),
        field("user", "Uta"),
    ]);
    const subpage = page("Mera Mera no Mi/Gallery", [
        field("type", "Logia"),
        field("first", "Chapter 158"),
    ]);

    const { fruits, unmatchedUsers, skipped } = normalizeDevilFruits([mera, gura, uo, doctorFruit, movieFruit, subpage], characters);
    assert.deepEqual(skipped, ["Uta Uta no Mi", "Mera Mera no Mi/Gallery"]);
    assert.deepEqual(fruits.map((f) => f.id), ["gura-gura-no-mi", "mera-mera-no-mi", "shiku-shiku-no-mi", "uo-uo-no-mi-model-seiryu"]);

    const meraOut = fruits.find((f) => f.id === "mera-mera-no-mi");
    assert.deepEqual(meraOut, {
        id: "mera-mera-no-mi",
        Name: "Mera Mera no Mi",
        JapaneseName: "メラメラの実",
        EnglishName: "Flame-Flame Fruit",
        Meaning: "Sound of fire burning",
        Type: "Logia",
        SubType: null,
        DebutChapter: 158,
        DebutEpisode: 94,
        FruitDebutChapter: 700,
        ImageFile: null,
        FormFiles: [],
        Users: [
            { Name: "Sabo", CharacterId: "sabo", Current: true, Note: null },
            { Name: "Portgas D. Ace", CharacterId: "portgas-d-ace", Current: false, Note: null },
        ],
    });

    const guraOut = fruits.find((f) => f.id === "gura-gura-no-mi");
    assert.deepEqual(guraOut.Users, [
        { Name: "Marshall D. Teach", CharacterId: "marshall-d-teach", Current: true, Note: null },
        { Name: "Edward Newgate", CharacterId: "edward-newgate", Current: false, Note: null },
    ]);

    const uoOut = fruits.find((f) => f.id === "uo-uo-no-mi-model-seiryu");
    assert.equal(uoOut.Type, "Zoan");
    assert.equal(uoOut.SubType, "Mythical");
    assert.deepEqual(uoOut.Users, [
        { Name: "Kaidou", CharacterId: "kaidou", Current: true, Note: "Natural" },
        { Name: "Kouzuki Momonosuke", CharacterId: "kouzuki-momonosuke", Current: true, Note: "Artificial" },
    ]);

    const docOut = fruits.find((f) => f.id === "shiku-shiku-no-mi");
    assert.deepEqual(docOut.Users, [
        { Name: "Doc Q", CharacterId: null, Current: true, Note: null },
        { Name: "A certain doctor", CharacterId: null, Current: true, Note: null },
    ]);
    assert.ok(unmatchedUsers.includes("Shiku Shiku no Mi: A certain doctor"));
});

test("fetchInfoboxPages sends the given template parameter", async () => {
    let seenTemplate;
    const fetchImpl = async (url) => {
        seenTemplate = new URL(url).searchParams.get("geititle");
        return new Response(JSON.stringify({ query: { pages: [{ title: "Mera Mera no Mi" }] } }), {
            status: 200,
            headers: { "content-type": "application/json" },
        });
    };
    const pages = await fetchInfoboxPages({ template: "Template:Devil Fruit Box", fetchImpl, pauseMs: 0 });
    assert.equal(seenTemplate, "Template:Devil Fruit Box");
    assert.equal(pages.length, 1);
});

test("parseFruitType and parseFruitEnglishName use the current value when the wiki separates two with <hr>", () => {
    const type = '<a href="/wiki/Paramecia" title="Paramecia">Paramecia</a><sup class="reference">[4]</sup><hr /><a href="/wiki/Zoan#Mythical_Zoan" title="Zoan">Mythical Zoan</a>';
    assert.deepEqual(parseFruitType(type), { Type: "Zoan", SubType: "Mythical" });
    assert.equal(parseFruitEnglishName("Gum-Gum Fruit<hr />Human-Human Fruit, Model: Nika"), "Gum-Gum Fruit");
});

test("normalizeDevilFruits drops Non-Canon users without listing them as unmatched", () => {
    const fruit = page("Ushi Ushi no Mi, Model: Giraffe", [
        field("first", "Chapter 506"),
        field("user", "Kaku\nUnnamed New World pirate (Non-Canon) \u2260"),
    ]);
    const { fruits, unmatchedUsers } = normalizeDevilFruits([fruit], [{ id: "kaku", Name: "Kaku" }]);
    assert.deepEqual(fruits[0].Users, [{ Name: "Kaku", CharacterId: "kaku", Current: true, Note: null }]);
    assert.deepEqual(unmatchedUsers, []);
});

const imageNode = (...images) => ({ type: "image", data: images });

test("infoboxImages lists images from nodes and groups, ignoring bad JSON", () => {
    const json = JSON.stringify([
        { data: [imageNode({ name: "A.png", url: "https://x/a.png", caption: "" }), { type: "group", data: { value: [imageNode({ name: "B.png", url: "https://x/b.png", caption: "Beast Form" })] } }] },
    ]);
    assert.deepEqual(infoboxImages(json), [
        { file: "A.png", url: "https://x/a.png", caption: null },
        { file: "B.png", url: "https://x/b.png", caption: "Beast Form" },
    ]);
    assert.deepEqual(infoboxImages("not json"), []);
    assert.deepEqual(infoboxImages(undefined), []);
});

test("normalizeDevilFruits keeps the image file and the transformation form files", () => {
    const fruit = page("Ushi Ushi no Mi, Model: Giraffe", [
        field("first", "Chapter 506"),
        imageNode(
            { name: "Ushi Ushi no Mi Model Giraffe Beast Form.png", url: "https://x/1.png", caption: "Beast Form" },
            { name: "Ushi Ushi no Mi Model Giraffe Infobox.png", url: "https://x/2.png", caption: "" },
            { name: "Ushi Ushi no Mi Model Giraffe Human-Beast Form.png", url: "https://x/3.png", caption: "Human-Beast Form" }
        ),
    ]);
    const { fruits } = normalizeDevilFruits([fruit]);
    assert.equal(fruits[0].ImageFile, "Ushi Ushi no Mi Model Giraffe Infobox.png");
    assert.deepEqual(fruits[0].FormFiles, [
        { Name: "Beast Form", File: "Ushi Ushi no Mi Model Giraffe Beast Form.png" },
        { Name: "Human-Beast Form", File: "Ushi Ushi no Mi Model Giraffe Human-Beast Form.png" },
    ]);
});

test("parseFruitImages uses the first image when all have caption, and null when none", () => {
    assert.deepEqual(parseFruitImages([{ file: "A.png", url: null, caption: "X" }, { file: "B.png", url: null, caption: "Y" }]), {
        ImageFile: "A.png",
        FormFiles: [{ Name: "Y", File: "B.png" }],
    });
    assert.deepEqual(parseFruitImages([]), { ImageFile: null, FormFiles: [] });
});

const fruitWith = (id, ImageFile, FormFiles = []) => ({ id, Name: id, ImageFile, FormFiles });

test("mergeFruitImages keeps the Image when the file did not change", () => {
    const stored = [{ ...fruitWith("a", "A.png"), Image: "https://c/a.png" }];
    const [fruit] = mergeFruitImages([fruitWith("a", "A.png")], stored);
    assert.equal(fruit.Image, "https://c/a.png");
});

test("mergeFruitImages drops the Image when the wiki file changed", () => {
    const stored = [{ ...fruitWith("a", "Old.png"), Image: "https://c/a.png" }];
    const [fruit] = mergeFruitImages([fruitWith("a", "New.png")], stored);
    assert.equal("Image" in fruit, false);
});

test("mergeFruitImages keeps matching forms and leaves new forms without image", () => {
    const stored = [{
        ...fruitWith("a", "A.png", [{ Name: "Beast", File: "B.png" }, { Name: "Hybrid", File: "H-old.png" }]),
        Image: "https://c/a.png",
        Forms: [{ Name: "Beast", Image: "https://c/b.png" }, { Name: "Hybrid", Image: "https://c/h.png" }],
    }];
    const [fruit] = mergeFruitImages(
        [fruitWith("a", "A.png", [{ Name: "Beast", File: "B.png" }, { Name: "Hybrid", File: "H-new.png" }, { Name: "Full", File: "F.png" }])],
        stored
    );
    assert.deepEqual(fruit.Forms, [{ Name: "Beast", Image: "https://c/b.png" }]);
});

test("mergeFruitImages leaves a new fruit without image and tolerates missing stored data", () => {
    const [fruit] = mergeFruitImages([fruitWith("n", "N.png")], [{ id: "other", Image: "x" }]);
    assert.equal("Image" in fruit, false);
    assert.equal("Forms" in fruit, false);
    assert.equal(mergeFruitImages([fruitWith("n", "N.png")], undefined).length, 1);
});
