import { fetchCharacterPages } from "../src/scripts/scrap/fetchCharacters.js";
import { USER_AGENT } from "../src/scripts/scrap/fetchVolumesHtml.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
    htmlToText,
    infoboxFields,
    parseBounty,
    currentAge,
    currentHeight,
    parseDebut,
    splitList,
    cleanName,
    characterSlug,
    normalizeCharacter,
    normalizeCharacters,
} from "../src/scripts/scrap/normalizeCharacters.js";

test("htmlToText converts <br>, drops references and tags, decodes entities and removes [n]", () => {
    const html = 'Line 1 &amp; &quot;quoted&quot; &#039;single&#039;<sup class="reference"><a href="#c">[1]</a></sup><br />  <br>Line 2 &#91;2&#93; &#x2605;';
    assert.equal(htmlToText(html), 'Line 1 & "quoted" \'single\'\nLine 2 ★');
    assert.equal(htmlToText(""), "");
    assert.equal(htmlToText(null), "");
});

test("infoboxFields extracts nested groups and handles empty or invalid JSON", () => {
    const json = JSON.stringify([
        {
            data: [
                { type: "data", data: { source: "jname", value: "モンキー・D・ルフィ" } },
                {
                    type: "group",
                    data: {
                        value: [
                            { type: "data", data: { source: "bounty", value: "3,000,000,000" } },
                            { type: "group", data: { value: [{ type: "data", data: { source: "dfname", value: "Gomu Gomu no Mi" } }] } },
                        ],
                    },
                },
            ],
        },
    ]);
    assert.deepEqual(infoboxFields(json), {
        jname: "モンキー・D・ルフィ",
        bounty: "3,000,000,000",
        dfname: "Gomu Gomu no Mi",
    });
    assert.deepEqual(infoboxFields(""), {});
    assert.deepEqual(infoboxFields("{broken"), {});
    assert.deepEqual(infoboxFields(null), {});
});

test("parseBounty reads the first line with an amount and Cross Guild stars", () => {
    assert.deepEqual(parseBounty("3,000,000,000\n1,500,000,000"), {
        Bounty: 3000000000,
        BountyAtLeast: false,
        BountyStars: null,
    });
    assert.deepEqual(parseBounty("Unknown"), {
        Bounty: null,
        BountyAtLeast: false,
        BountyStars: null,
    });
    assert.deepEqual(parseBounty("★★★★★\n(500,000,000)"), {
        Bounty: 500000000,
        BountyAtLeast: false,
        BountyStars: 5,
    });
    assert.deepEqual(parseBounty("At least ★\n(At least 100,000,000)"), {
        Bounty: 100000000,
        BountyAtLeast: true,
        BountyStars: 1,
    });
    assert.deepEqual(parseBounty("550,000,000\nAt least 100,000,000"), {
        Bounty: 550000000,
        BountyAtLeast: false,
        BountyStars: null,
    });
    assert.deepEqual(parseBounty("177,000,000 (Only Alive)"), {
        Bounty: 177000000,
        BountyAtLeast: false,
        BountyStars: null,
    });
});

test("currentAge reads the first integer of the last line", () => {
    assert.equal(currentAge("7 (debut);\n17 (pre-timeskip);\n19 (post-timeskip)"), 19);
    assert.equal(currentAge(null), null);
    assert.equal(currentAge("Unknown"), null);
});

test("currentHeight reads the cm value on the last line", () => {
    assert.equal(currentHeight('174 cm (5\'9") (debut)\n176 cm (5\'9") (after timeskip)'), 176);
    assert.equal(currentHeight("2,200 cm"), 2200);
    assert.equal(currentHeight(null), null);
});

test("parseDebut extracts manga chapter and anime episode", () => {
    assert.deepEqual(parseDebut("Chapter 442; Episode 337"), { chapter: 442, episode: 337 });
    assert.deepEqual(parseDebut("Movie 2"), { chapter: null, episode: null });
    assert.deepEqual(parseDebut("Chapter 1100"), { chapter: 1100, episode: null });
});

test("splitList splits by newlines and semicolons outside parentheses, trims and drops empty items", () => {
    assert.deepEqual(splitList("Straw Hat Pirates; Four Emperors\n ; Dadan Family (former); "), [
        "Straw Hat Pirates",
        "Four Emperors",
        "Dadan Family (former)",
    ]);
    assert.deepEqual(splitList('Gin (鬼人のギン, 4Kids: "Diablo"; Funimation: "Demon"); Second'), [
        'Gin (鬼人のギン, 4Kids: "Diablo"; Funimation: "Demon")',
        "Second",
    ]);
    assert.deepEqual(splitList(null), []);
});

test("cleanName strips quotes, Japanese reading parentheticals and dub/translation notes", () => {
    assert.equal(cleanName('"Straw Hat Luffy" (麦わらのルフィ, Mugiwara no Rufi?)'), "Straw Hat Luffy");
    assert.equal(cleanName("Straw Hat Luffy (麦わらのルフィ, Mugiwara no Rufi)"), "Straw Hat Luffy");
    assert.equal(cleanName("Pirate King (海賊王, Kaizoku-Ō, King of the Pirates (English versions))"), "Pirate King");
    assert.equal(cleanName("Mr. Prince (Mr. プリンス, Misutā Purinsu)"), "Mr. Prince");
    assert.equal(cleanName("Mr. 1 (Mr. 1（ミスター・ワン）, Misutā Wan)"), "Mr. 1");
    assert.equal(cleanName("Master (M（マスター）, Masutā)"), "Master");
    assert.equal(cleanName("One-Two Jango (as a pirate) (1・2のジャンゴ, Ichi Ni no Jango)"), "One-Two Jango (as a pirate)");
    assert.equal(cleanName("Blackbeard (Black Beard in the edited dub)"), "Blackbeard");
    assert.equal(cleanName("Arlong the Saw (English versions: Saw-Tooth Arlong)"), "Arlong the Saw");
    assert.equal(cleanName("Big Mom (Funimation subs (formerly): Big Mam)"), "Big Mom");
    assert.equal(cleanName('"First Son of the Sea" (海侠, Kaikyō?) (former)'), "First Son of the Sea (former)");
});

test("normalizeCharacter handles real pageprops HTML for epithets and aliases", () => {
    const luffyEpithet = 'Straw Hat Luffy<span style="font-weight: normal"> (<span class="t&#95;nihongo&#95;kanji" lang="ja">麦わらのルフィ</span><span class="t&#95;nihongo&#95;comma">,</span> <i><span class="t&#95;nihongo&#95;romaji">Mugiwara no Rufi</span></i><span class="t&#95;nihongo&#95;help"><sup><!--IWLINK\'" 30--></sup></span>)</span><sup id="cite&#95;ref-Epithet&#95;10-0" class="reference"><a href="#cite_note-Epithet-10"><span class="cite-bracket">&#91;</span>10<span class="cite-bracket">&#93;</span></a></sup>';
    const luffyAlias = 'Lucy<span style="font-weight: normal"> (<span class="t&#95;nihongo&#95;kanji" lang="ja">ルーシー</span><span class="t&#95;nihongo&#95;comma">,</span> <i><span class="t&#95;nihongo&#95;romaji">Rūshī</span></i>)</span><br/><p>Luffy-tarou';
    const ginEpithet = 'Gin the "Man-Demon"<span style="font-weight: normal"> (<span class="t&#95;nihongo&#95;kanji" lang="ja">鬼人のギン</span><span class="t&#95;nihongo&#95;comma">,</span> <i><span class="t&#95;nihongo&#95;romaji">Kijin no Gin</span></i><span class="t&#95;nihongo&#95;help"><sup><!--IWLINK\'" 7--></sup></span>, 4Kids: "Diablo"; Funimation: "Cold-Hearted Demon")</span>';

    const luffy = normalizeCharacter("Monkey D. Luffy", {
        bounty: "3,000,000,000",
        status: "Alive",
        epithet: luffyEpithet,
        alias: luffyAlias,
        first: "Chapter 1",
    });
    assert.equal(luffy.Epithet, "Straw Hat Luffy");
    assert.deepEqual(luffy.Alias, ["Lucy", "Luffy-tarou"]);

    const gin = normalizeCharacter("Gin", {
        bounty: "12,000,000",
        status: "Alive",
        epithet: ginEpithet,
        first: "Chapter 44",
    });
    assert.equal(gin.Epithet, "Gin the Man-Demon");
});

test("htmlToText turns hr, p, div and li into line breaks", () => {
    assert.equal(htmlToText("a<hr />b"), "a\nb");
    assert.equal(htmlToText("a<p>b</p><div>c</div><ul><li>d</li><li>e</li></ul>"), "a\nb\nc\nd\ne");
    assert.equal(htmlToText("a<br/>b"), "a\nb");
});

test("characterSlug builds a stable id without stripping suffixes", () => {
    assert.equal(characterSlug("Monkey D. Luffy"), "monkey-d-luffy");
    assert.equal(characterSlug("Edward_Newgate"), "edward-newgate");
});

test("normalizeCharacter handles alive with Devil Fruit, deceased with age2, and skips movie/no-bounty", () => {
    const luffy = normalizeCharacter("Monkey D. Luffy", {
        jname: "モンキー・D・ルフィ",
        rname: "Monkī Dī Rufi",
        epithet: '"Straw Hat Luffy" (麦わらのルフィ, Mugiwara no Rufi?)',
        alias: '"Lucy" (ルーシー, Rūshī?);<br>"Luffy-tarou" (ルフィ太郎, Rufi-tarō?)',
        bounty: "3,000,000,000<br>1,500,000,000",
        status: "Alive",
        age: "7 (debut);<br>17 (pre-timeskip);<br>19 (post-timeskip)",
        birth: "May 5th",
        height: '172 cm (debut)<br>174 cm (after timeskip)',
        origin: "East Blue<br>(Foosha Village)",
        affiliation: "Straw Hat Pirates; Four Emperors;<br>Dadan Family (former)",
        occupation: "Pirate Captain; Emperor",
        dfname: "Gomu Gomu no Mi",
        dfename: "Gum-Gum Fruit",
        dfmeaning: "Rubber;<br>Human;<br>Nika",
        dftype: "Paramecia<br>(Mythical Zoan)",
        first: "Chapter 1; Episode 1",
    });

    assert.deepEqual(luffy, {
        id: "monkey-d-luffy",
        Name: "Monkey D. Luffy",
        JapaneseName: "モンキー・D・ルフィ",
        RomanizedName: "Monkī Dī Rufi",
        Epithet: "Straw Hat Luffy",
        Alias: ["Lucy", "Luffy-tarou"],
        HasBounty: true,
        Bounty: 3000000000,
        BountyAtLeast: false,
        BountyStars: null,
        Status: "Alive",
        Age: 19,
        Birthday: "May 5th",
        HeightCm: 174,
        Origin: "East Blue (Foosha Village)",
        Affiliations: ["Straw Hat Pirates", "Four Emperors", "Dadan Family (former)"],
        Occupations: ["Pirate Captain", "Emperor"],
        DevilFruits: [
            {
                Name: "Gomu Gomu no Mi",
                EnglishName: "Gum-Gum Fruit",
                Meaning: "Rubber; Human; Nika",
                Type: "Paramecia (Mythical Zoan)",
            },
        ],
        DebutChapter: 1,
        DebutEpisode: 1,
    });

    const ace = normalizeCharacter("Portgas D. Ace", {
        bounty: "550,000,000",
        status: "Deceased",
        age2: "20 (at death)",
        dfname: "Mera Mera no Mi",
        dfename: "Flame-Flame Fruit",
        dfmeaning: "Sound of fire burning",
        dftype: "Logia",
        first: "Chapter 154; Episode 91",
    });
    assert.equal(ace.Age, 20);
    assert.equal(ace.Status, "Deceased");
    assert.equal(ace.DevilFruits.length, 1);

    const movieOnly = normalizeCharacter("Bear King", {
        bounty: "11,600,000",
        status: "Alive",
        first: "Movie 2",
    });
    assert.equal(movieOnly, null);

    const noBounty = normalizeCharacter("Makino", {
        status: "Alive",
        first: "Chapter 1; Episode 4",
    });
    assert.equal(noBounty, null);
});

test("normalizeCharacter includes Devil Fruit users without a bounty and flags HasBounty", () => {
    const lucci = normalizeCharacter("Rob Lucci", {
        status: "Alive",
        dfname: "Neko Neko no Mi, Model: Leopard",
        first: "Chapter 188; Episode 99",
    });
    assert.equal(lucci.HasBounty, false);
    assert.equal(lucci.Bounty, null);
    assert.equal(lucci.DevilFruits.length, 1);

    const unknownBounty = normalizeCharacter("Monkey D. Dragon", {
        bounty: "Unknown",
        status: "Alive",
        first: "Chapter 100",
    });
    assert.equal(unknownBounty.HasBounty, true);
    assert.equal(unknownBounty.Bounty, null);

    const neither = normalizeCharacter("Makino", { status: "Alive", first: "Chapter 1" });
    assert.equal(neither, null);
});

test("normalizeCharacters sorts by Name, tracks skipped pages and rejects duplicate ids", () => {
    const page = (title, data) => ({ title, pageprops: { infoboxes: JSON.stringify([{ data }]) } });
    const zoro = page("Roronoa Zoro", [
        { type: "data", data: { source: "bounty", value: "1,111,000,000" } },
        { type: "data", data: { source: "status", value: "Alive" } },
        { type: "data", data: { source: "first", value: "Chapter 3" } },
    ]);
    const arlong = page("Arlong", [
        { type: "data", data: { source: "bounty", value: "20,000,000" } },
        { type: "data", data: { source: "status", value: "Alive" } },
        { type: "data", data: { source: "first", value: "Chapter 69" } },
    ]);
    const movie = page("Uta", [
        { type: "data", data: { source: "bounty", value: "Unknown" } },
        { type: "data", data: { source: "first", value: "Film Red" } },
    ]);

    const { characters, skipped } = normalizeCharacters([zoro, movie, arlong]);
    assert.deepEqual(characters.map((c) => c.Name), ["Arlong", "Roronoa Zoro"]);
    assert.deepEqual(skipped, ["Uta"]);

    const dup = page("Arlong ", [
        { type: "data", data: { source: "bounty", value: "20,000,000" } },
        { type: "data", data: { source: "first", value: "Chapter 69" } },
    ]);
    assert.throws(() => normalizeCharacters([arlong, dup]), /same id: arlong/);

    const luffyData = [
        { type: "data", data: { source: "bounty", value: "3,000,000,000" } },
        { type: "data", data: { source: "status", value: "Alive" } },
        { type: "data", data: { source: "first", value: "Chapter 1" } },
    ];
    const subpageResult = normalizeCharacters([page("Monkey D. Luffy", luffyData), page("Monkey D. Luffy/History", luffyData)]);
    assert.deepEqual(subpageResult.characters.map((c) => c.id), ["monkey-d-luffy"]);
    assert.deepEqual(subpageResult.skipped, ["Monkey D. Luffy/History"]);
});

test("fetchCharacterPages follows continue across batches, sends User-Agent and merges pages", async () => {
    const requests = [];
    const fetchImpl = async (url, options) => {
        const parsed = new URL(url);
        requests.push({ params: Object.fromEntries(parsed.searchParams), headers: options?.headers });
        if (requests.length === 1) {
            return new Response(
                JSON.stringify({
                    continue: { geicontinue: "0|99", continue: "||" },
                    query: { pages: [{ title: "Monkey D. Luffy", pageprops: { infoboxes: "[]" } }] },
                }),
                { status: 200, headers: { "content-type": "application/json" } }
            );
        }
        return new Response(
            JSON.stringify({
                query: { pages: [{ title: "Roronoa Zoro", pageprops: { infoboxes: "[]" } }] },
            }),
            { status: 200, headers: { "content-type": "application/json" } }
        );
    };

    const pages = await fetchCharacterPages({ fetchImpl, pauseMs: 0 });
    assert.equal(pages.length, 2);
    assert.deepEqual(pages.map((p) => p.title), ["Monkey D. Luffy", "Roronoa Zoro"]);

    assert.equal(requests.length, 2);
    assert.equal(requests[0].headers["user-agent"], USER_AGENT);
    assert.equal(requests[0].params.action, "query");
    assert.equal(requests[0].params.generator, "embeddedin");
    assert.equal(requests[0].params.geititle, "Template:Char Box");
    assert.equal(requests[0].params.geilimit, "50");
    assert.equal(requests[0].params.ppprop, "infoboxes");
    assert.equal(requests[1].params.geicontinue, "0|99");
    assert.equal(requests[1].params.continue, "||");
});

test("fetchCharacterPages fails with batch number on HTML/403 and propagates API errors", async () => {
    const html403 = async () => new Response("<html>Challenge</html>", { status: 403, headers: { "content-type": "text/html" } });
    await assert.rejects(() => fetchCharacterPages({ fetchImpl: html403, pauseMs: 0 }), /batch 1.*HTTP 403/);

    const apiError = async () =>
        new Response(JSON.stringify({ error: { code: "badquery", info: "Bad query parameter" } }), {
            status: 200,
            headers: { "content-type": "application/json" },
        });
    await assert.rejects(() => fetchCharacterPages({ fetchImpl: apiError, pauseMs: 0 }), /Bad query parameter/);
});
