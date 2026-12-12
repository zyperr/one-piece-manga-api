import { test } from "node:test";
import assert from "node:assert/strict";
import {
    infoboxLabeledFields,
    parseMemberEntry,
    normalizeOrganization,
    affiliationNames,
    buildMemberships,
    normalizeOrganizations,
    parseOrganizationImages,
    mergeOrganizationImages,
} from "../src/scripts/scrap/normalizeOrganizations.js";
import { infoboxImages } from "../src/scripts/scrap/normalizeCharacters.js";
import { fetchCategoryMembers, fetchRedirects, fetchOrganizationSources, SIMPLE_BOX_CATEGORIES } from "../src/scripts/scrap/fetchOrganizations.js";

const page = (title, data) => ({ title, pageprops: { infoboxes: JSON.stringify([{ data }]) } });
const field = (source, value, label) => ({ type: "data", data: { source, value, ...(label === undefined ? {} : { label }) } });

const characters = [
    { id: "monkey-d-luffy", Name: "Monkey D. Luffy", Affiliations: ["Straw Hat Pirates", "Four Emperors"] },
    { id: "roronoa-zoro", Name: "Roronoa Zoro", Affiliations: ["Straw Hat Pirates"] },
    { id: "crocodile", Name: "Crocodile", Affiliations: ["Cross Guild", "Seven Warlords of the Sea (former)", "Baroque Works (former)"] },
    { id: "sakazuki", Name: "Sakazuki", Affiliations: ["Marines"] },
    { id: "sengoku", Name: "Sengoku", Affiliations: ["Marines (former)"] },
    { id: "nefertari-vivi", Name: "Nefertari Vivi", Affiliations: ["Alabasta Kingdom", "Baroque Works (undercover)"] },
    { id: "nefertari-cobra", Name: "Nefertari Cobra", Affiliations: ["World Nobles", "Wano Country"] },
    { id: "vinsmoke-sanji", Name: "Vinsmoke Sanji", Affiliations: ["Straw Hat Pirates", "Germa 66 (former, temporary)", "Straw Hat Pirates (former)"] },
];

const strawHats = page("Straw Hat Pirates", [
    field("jname", "麦わらの一味", "Japanese Name:"),
    field("rname", "Mugiwara no Ichimi"),
    field("ename", "Straw Hat Crew (VIZ)<br>Straw Hats (Funimation dub)"),
    field("first", "Chapter 1; Episode 1", "First Appearance"),
    field("extra1", '<a href="/wiki/Monkey_D._Luffy" title="Monkey D. Luffy">Monkey D. Luffy</a>', "Captain:"),
    field("extra2", "Pirate", "Occupation:"),
    field("extra3", "<a>Going Merry</a><br>Thousand Sunny", "Main Ship:"),
    field("extra4", "8,816,001,000<br>7,000,000,000", "Total Bounty"),
    field("extra5", "East Blue", "Origin"),
    field("extra6", "Roronoa Zoro", "Main Members"),
    field("status", "Active", "Status"),
]);

const marines = page("Marines", [
    field("first", "Chapter 1; Episode 1", "First"),
    field("extra1", "Sakazuki (Current)<br>Sengoku (Former)", '<a href="/wiki/Marine_Ranks#Fleet_Admiral" title="Marine Ranks">Fleet Admiral</a>:'),
    field("extra2", "Marine Headquarters", "Leader(s):"),
    field("extra3", "World Government", "Affiliation:"),
]);

const warlords = page("Seven Warlords of the Sea", [
    field("jname", "王下七武海"),
    field("rname", "Ōka Shichibukai"),
    field("ename", "Seven Warlords of the Sea (VIZ)"),
    field("first", "Chapter 49; Episode 23"),
    field("extra1", "At least 871,000,000<br>Berry", "Total Former Bounty:"),
    field("extra2", "Sanctioned Privateers", "Occupation"),
    field("extra3", "World Government (former)", "Affiliation:"),
]);

const germa = page("Germa 66", [
    field("first", "Chapter 505"),
    field("extra1", "Vinsmoke Family, Germa Kingdom", "Affiliation:"),
    field("extra2", "Vinsmoke Judge", "Leader"),
]);

const belly = page("Belly", [field("first", "Chapter 1")]);
const movieCrew = page("Red Hair Pirates (Film)", [field("first", "Film Red")]);
const subPage = page("Straw Hat Pirates/Gallery", [field("first", "Chapter 1")]);

const worldGovernment = page("World Government", [field("first", "Chapter 1")]);
const worldNoble = page("World Noble", [field("first", "Chapter 502")]);
const crossGuild = page("Cross Guild", [field("first", "Chapter 1058")]);
const baroque = page("Baroque Works", [field("first", "Chapter 24")]);

test("infoboxLabeledFields cleans the label (HTML and trailing colon), walks groups and tolerates bad JSON", () => {
    const json = JSON.stringify([{ data: [
        field("extra1", "Sakazuki", '<a href="/wiki/Marine_Ranks#Fleet_Admiral" title="Marine Ranks">Fleet Admiral</a>:'),
        { type: "group", data: { value: [field("jname", "海軍")] } },
        { type: "data", data: { source: "empty", value: null, label: "Nothing" } },
    ] }]);
    assert.deepEqual(infoboxLabeledFields(json), [
        { source: "extra1", label: "Fleet Admiral", value: "Sakazuki" },
        { source: "jname", label: "", value: "海軍" },
    ]);
    assert.deepEqual(infoboxLabeledFields("{broken"), []);
    assert.deepEqual(infoboxLabeledFields(""), []);
    assert.deepEqual(infoboxLabeledFields(undefined), []);
});

test("parseMemberEntry splits the name from its notes and detects former members", () => {
    assert.deepEqual(parseMemberEntry("Sakazuki (Current)"), { Name: "Sakazuki", Current: true, Note: "Current" });
    assert.deepEqual(parseMemberEntry("Sengoku (Former)"), { Name: "Sengoku", Current: false, Note: "Former" });
    assert.deepEqual(parseMemberEntry("Seven Warlords of the Sea (former, temporary)"), { Name: "Seven Warlords of the Sea", Current: false, Note: "former, temporary" });
    assert.deepEqual(parseMemberEntry("Baroque Works (undercover)"), { Name: "Baroque Works", Current: true, Note: "undercover" });
    assert.deepEqual(parseMemberEntry("Straw Hat Pirates"), { Name: "Straw Hat Pirates", Current: true, Note: null });
    for (const note of ["Disbanded", "defected", "Resigned", "post mortem", "deceased", "retired", "expelled", "left", "Dissolved", "revoked", "semi-retired", "undercover, former"]) {
        assert.equal(parseMemberEntry(`Group (${note})`).Current, false, note);
    }
});

test("parseMemberEntry matches whole words only and discards non-canon, filler and movie entries", () => {
    assert.equal(parseMemberEntry("Marines (formerly 153rd Branch)").Current, true);
    assert.equal(parseMemberEntry("Marines (undercover)").Current, true);
    assert.equal(parseMemberEntry("Marines (undercover, former)").Current, false);
    for (const note of ["Non-Canon", "movie, former", "filler, temporary", "Filler"]) {
        assert.equal(parseMemberEntry(`Group (${note})`), null, note);
    }
});

test("discarded entries are dropped from members, leaders, affiliations and affiliation names", () => {
    const characters = [{ id: "a", Name: "A", Affiliations: ["Group (Non-Canon)", "Group (movie, former)", "Other (filler, temporary)", "Group (formerly 153rd Branch)"] }];
    const { organizations } = buildMemberships([{ id: "group", Name: "Group" }, { id: "other", Name: "Other" }], characters);
    assert.deepEqual(organizations.find((o) => o.id === "group").Members, [{ CharacterId: "a", Current: true, Note: "formerly 153rd Branch" }]);
    assert.deepEqual(organizations.find((o) => o.id === "other").Members, []);
    assert.deepEqual(affiliationNames([{ Affiliations: ["Other (filler, temporary)", "Group (Dissolved)"] }]), ["Group"]);

    const fields = [
        { source: "first", label: "First", value: "Chapter 1" },
        { source: "extra1", label: "Leader", value: "Boss (Non-Canon)<br>Chief (Dissolved)" },
        { source: "extra2", label: "Affiliation", value: "Alpha (movie)<br>Beta (revoked)" },
    ];
    const org = normalizeOrganization("Test", "crew", fields);
    assert.deepEqual(org.Leaders.map((l) => [l.Name, l.Current]), [["Chief", false]]);
    assert.deepEqual(org.Affiliations.map((a) => [a.Name, a.Current]), [["Beta", false]]);
});

test("normalizeOrganization reads the Straw Hat Pirates crew by label", () => {
    const fields = infoboxLabeledFields(strawHats.pageprops.infoboxes);
    const crew = normalizeOrganization("Straw Hat Pirates", "crew", fields, { formerGroups: new Set() });
    assert.deepEqual(crew, {
        id: "straw-hat-pirates",
        Name: "Straw Hat Pirates",
        Kind: "crew",
        JapaneseName: "麦わらの一味",
        RomanizedName: "Mugiwara no Ichimi",
        EnglishName: "Straw Hat Crew",
        DebutChapter: 1,
        DebutEpisode: 1,
        Status: "Active",
        Occupation: "Pirate",
        Residency: null,
        TotalBounty: 8816001000,
        TotalBountyAtLeast: false,
        ImageFile: null,
        OtherImageFiles: [],
        Ships: ["Going Merry", "Thousand Sunny"],
        Leaders: [{ Name: "Monkey D. Luffy", CharacterId: null, Role: "Captain", Current: true }],
        Affiliations: [],
        Members: [],
    });
});

test("normalizeOrganization takes Leader(s) and Fleet Admiral of the Marines with their Current flag", () => {
    const marine = normalizeOrganization("Marines", "organization", infoboxLabeledFields(marines.pageprops.infoboxes));
    assert.deepEqual(marine.Leaders, [
        { Name: "Sakazuki", CharacterId: null, Role: "Fleet Admiral", Current: true },
        { Name: "Sengoku", CharacterId: null, Role: "Fleet Admiral", Current: false },
        { Name: "Marine Headquarters", CharacterId: null, Role: "Leader(s)", Current: true },
    ]);
    assert.deepEqual(marine.Affiliations, [{ Name: "World Government", OrganizationId: null, Current: true }]);
    assert.equal(marine.Status, null);
    assert.equal(marine.TotalBounty, null);
});

test("normalizeOrganization marks a Former Groups page as Disbanded and reads the 'At least' bounty and former affiliation", () => {
    const fields = infoboxLabeledFields(warlords.pageprops.infoboxes);
    const org = normalizeOrganization("Seven Warlords of the Sea", "organization", fields, { formerGroups: new Set(["Seven Warlords of the Sea"]) });
    assert.equal(org.Status, "Disbanded");
    assert.equal(org.TotalBounty, 871000000);
    assert.equal(org.TotalBountyAtLeast, true);
    assert.equal(org.Occupation, "Sanctioned Privateers");
    assert.equal(org.EnglishName, "Seven Warlords of the Sea");
    assert.equal(org.DebutChapter, 49);
    assert.equal(org.DebutEpisode, 23);
    assert.deepEqual(org.Affiliations, [{ Name: "World Government", OrganizationId: null, Current: false }]);

    // without the category the status stays unknown, and an explicit Status field wins over the category
    assert.equal(normalizeOrganization("Seven Warlords of the Sea", "organization", fields, { formerGroups: new Set() }).Status, null);
    const withStatus = [...fields, { source: "status", label: "Status", value: "Active" }];
    assert.equal(normalizeOrganization("Seven Warlords of the Sea", "organization", withStatus, { formerGroups: new Set(["Seven Warlords of the Sea"]) }).Status, "Active");
});

test("normalizeOrganization keeps Germa 66 'Vinsmoke Family, Germa Kingdom' as a single unlinked affiliation", () => {
    const org = normalizeOrganization("Germa 66", "organization", infoboxLabeledFields(germa.pageprops.infoboxes));
    assert.deepEqual(org.Affiliations, [{ Name: "Vinsmoke Family, Germa Kingdom", OrganizationId: null, Current: true }]);
    assert.equal(org.Leaders[0].Role, "Leader");
});

test("normalizeOrganization returns null for sub pages and pages without a manga chapter", () => {
    for (const [title, p] of [["Straw Hat Pirates/Gallery", subPage], ["Red Hair Pirates (Film)", movieCrew]]) {
        assert.equal(normalizeOrganization(title, "crew", infoboxLabeledFields(p.pageprops.infoboxes)), null, title);
    }
    assert.equal(normalizeOrganization("", "crew", []), null);
    assert.equal(normalizeOrganization("X", "crew", null), null);
});

test("affiliationNames lists each distinct name once, without notes", () => {
    const names = affiliationNames(characters);
    assert.ok(names.includes("World Nobles"));
    assert.ok(names.includes("Germa 66"));
    assert.ok(!names.some((name) => name.includes("(")));
    assert.equal(names.filter((name) => name === "Straw Hat Pirates").length, 1);
});

test("buildMemberships marks former members, resolves redirects and ignores places", () => {
    const orgs = [
        { id: "seven-warlords-of-the-sea", Name: "Seven Warlords of the Sea" },
        { id: "world-noble", Name: "World Noble" },
        { id: "baroque-works", Name: "Baroque Works" },
        { id: "straw-hat-pirates", Name: "Straw Hat Pirates" },
    ];
    const redirects = new Map([["World Nobles", "World Noble"]]);
    const { organizations, unmatched } = buildMemberships(orgs, characters, redirects);
    const byId = Object.fromEntries(organizations.map((o) => [o.id, o]));

    assert.deepEqual(byId["seven-warlords-of-the-sea"].Members, [{ CharacterId: "crocodile", Current: false, Note: "former" }]);
    assert.deepEqual(byId["world-noble"].Members, [{ CharacterId: "nefertari-cobra", Current: true, Note: null }]);
    // current first, then by CharacterId; Sanji's repeated entry keeps the first one
    assert.deepEqual(byId["baroque-works"].Members, [
        { CharacterId: "nefertari-vivi", Current: true, Note: "undercover" },
        { CharacterId: "crocodile", Current: false, Note: "former" },
    ]);
    assert.deepEqual(byId["straw-hat-pirates"].Members.map((m) => m.CharacterId), ["monkey-d-luffy", "roronoa-zoro", "vinsmoke-sanji"]);
    assert.ok(unmatched.includes("Nefertari Cobra: Wano Country"));
    assert.ok(unmatched.includes("Nefertari Vivi: Alabasta Kingdom"));
    assert.ok(!unmatched.some((item) => item.includes("World Nobles")));
});

test("normalizeOrganizations merges the three templates, links leaders, affiliations and members, and drops concepts", () => {
    const { organizations, skipped, unmatchedAffiliations } = normalizeOrganizations(
        { crew: [strawHats, subPage], organization: [marines, warlords, worldGovernment, worldNoble, crossGuild, baroque], simpleBox: [germa, belly, warlords] },
        characters,
        {
            formerGroups: new Set(["Seven Warlords of the Sea"]),
            simpleBoxGroups: new Set(["Germa 66", "Seven Warlords of the Sea"]),
            redirects: new Map([["World Nobles", "World Noble"]]),
        }
    );
    assert.deepEqual(organizations.map((o) => o.id), [
        "baroque-works", "cross-guild", "germa-66", "marines", "seven-warlords-of-the-sea", "straw-hat-pirates", "world-government", "world-noble",
    ]);
    assert.deepEqual(skipped.sort(), ["Belly", "Straw Hat Pirates/Gallery"]);

    const byId = Object.fromEntries(organizations.map((o) => [o.id, o]));
    assert.equal(byId["straw-hat-pirates"].Kind, "crew");
    assert.equal(byId["germa-66"].Kind, "organization");
    assert.equal(byId["seven-warlords-of-the-sea"].Status, "Disbanded");
    assert.deepEqual(byId["straw-hat-pirates"].Leaders, [{ Name: "Monkey D. Luffy", CharacterId: "monkey-d-luffy", Role: "Captain", Current: true }]);
    assert.deepEqual(byId.marines.Leaders.map((l) => [l.CharacterId, l.Current]), [["sakazuki", true], ["sengoku", false], [null, true]]);
    assert.deepEqual(byId.marines.Affiliations, [{ Name: "World Government", OrganizationId: "world-government", Current: true }]);
    assert.deepEqual(byId["seven-warlords-of-the-sea"].Affiliations, [{ Name: "World Government", OrganizationId: "world-government", Current: false }]);
    assert.deepEqual(byId["germa-66"].Affiliations[0].OrganizationId, null);
    assert.deepEqual(byId["seven-warlords-of-the-sea"].Members, [{ CharacterId: "crocodile", Current: false, Note: "former" }]);
    assert.deepEqual(byId.marines.Members.map((m) => [m.CharacterId, m.Current]), [["sakazuki", true], ["sengoku", false]]);
    assert.deepEqual(byId["world-noble"].Members.map((m) => m.CharacterId), ["nefertari-cobra"]);
    assert.deepEqual(byId["germa-66"].Members, [{ CharacterId: "vinsmoke-sanji", Current: false, Note: "former, temporary" }]);
    assert.ok(unmatchedAffiliations.includes("Nefertari Cobra: Wano Country"));
});

test("normalizeOrganizations throws when two different pages give the same id", () => {
    const a = page("Red Hair Pirates", [field("first", "Chapter 1")]);
    const b = page("Red-Hair Pirates", [field("first", "Chapter 1")]);
    assert.throws(() => normalizeOrganizations({ crew: [a, b] }, []), /same id: red-hair-pirates/);
});

test("normalizeOrganizations tolerates empty input", () => {
    assert.deepEqual(normalizeOrganizations({}, []), { organizations: [], skipped: [], unmatchedAffiliations: [] });
});

const jsonResponse = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

test("fetchCategoryMembers follows continue and sends the category parameters", async () => {
    const seen = [];
    const fetchImpl = async (url) => {
        const params = new URL(url).searchParams;
        seen.push(Object.fromEntries(params));
        if (!params.get("cmcontinue")) {
            return jsonResponse({ continue: { cmcontinue: "page|NEXT", continue: "-||" }, query: { categorymembers: [{ title: "Germa 66" }, { title: "CP0" }] } });
        }
        return jsonResponse({ query: { categorymembers: [{ title: "Marine Headquarters" }] } });
    };
    const titles = await fetchCategoryMembers({ category: "Marine Groups", fetchImpl, pauseMs: 0 });
    assert.deepEqual(titles, ["Germa 66", "CP0", "Marine Headquarters"]);
    assert.equal(seen.length, 2);
    assert.equal(seen[0].list, "categorymembers");
    assert.equal(seen[0].cmtitle, "Category:Marine Groups");
    assert.equal(seen[0].cmtype, "page");
    assert.equal(seen[0].cmlimit, "500");
    assert.equal(seen[1].cmcontinue, "page|NEXT");
    assert.equal(seen[1].continue, "-||");
});

test("fetchCategoryMembers fails on a non JSON answer, an API error and a missing category", async () => {
    const html = async () => new Response("<html>blocked</html>", { status: 403, headers: { "content-type": "text/html" } });
    await assert.rejects(fetchCategoryMembers({ category: "X", fetchImpl: html, pauseMs: 0 }), /did not answer with JSON/);
    const apiError = async () => jsonResponse({ error: { code: "bad", info: "Bad request" } });
    await assert.rejects(fetchCategoryMembers({ category: "X", fetchImpl: apiError, pauseMs: 0 }), /Bad request/);
    await assert.rejects(fetchCategoryMembers({ fetchImpl: apiError }), /category is required/);
});

test("fetchRedirects asks in batches of 50 and keeps only the names whose title changes", async () => {
    const names = Array.from({ length: 120 }, (_, i) => `Group ${i}`);
    names.push("World Nobles", "marines", "Bad|Name", "Group 3");
    const batches = [];
    const fetchImpl = async (url) => {
        const titles = new URL(url).searchParams.get("titles").split("|");
        assert.equal(new URL(url).searchParams.get("redirects"), "1");
        batches.push(titles);
        const redirects = titles.includes("World Nobles") ? [{ from: "World Nobles", to: "World Noble" }] : [];
        // "marines" is normalized to "Marines" first and Marines redirects to Marine Corps
        const normalized = titles.includes("marines") ? [{ from: "marines", to: "Marines" }] : [];
        if (titles.includes("marines")) redirects.push({ from: "Marines", to: "Marine Corps" });
        return jsonResponse({ query: { normalized, redirects, pages: [] } });
    };
    const resolved = await fetchRedirects({ names, fetchImpl, pauseMs: 0 });
    assert.deepEqual(batches.map((b) => b.length), [50, 50, 22]); // 122 asked names: duplicates and the name with "|" are out
    assert.deepEqual(Object.fromEntries(resolved), { "World Nobles": "World Noble", marines: "Marine Corps" });
    assert.equal((await fetchRedirects({ names: [], fetchImpl })).size, 0);
    assert.equal((await fetchRedirects({ fetchImpl })).size, 0);
});

test("fetchOrganizationSources downloads the three templates and the six categories", async () => {
    const calls = [];
    const fetchImpl = async (url) => {
        const params = new URL(url).searchParams;
        calls.push(params.get("geititle") ?? params.get("cmtitle"));
        if (params.get("generator")) return jsonResponse({ query: { pages: [{ title: `Page of ${params.get("geititle")}`, pageprops: {} }] } });
        const category = params.get("cmtitle").replace("Category:", "");
        return jsonResponse({ query: { categorymembers: [{ title: `Member of ${category}` }] } });
    };
    const { pagesByKind, simpleBoxGroups, formerGroups } = await fetchOrganizationSources({ fetchImpl, pauseMs: 0 });
    assert.equal(pagesByKind.crew[0].title, "Page of Template:Crew Box");
    assert.equal(pagesByKind.organization[0].title, "Page of Template:Organization Box");
    assert.equal(pagesByKind.simpleBox[0].title, "Page of Template:Simple Box");
    assert.deepEqual(calls.slice(3), SIMPLE_BOX_CATEGORIES.map((c) => `Category:${c}`));
    assert.equal(simpleBoxGroups.size, 6);
    assert.deepEqual([...formerGroups], ["Member of Former Groups"]);
});

// --- Images ---

const img = (file, caption = null) => ({ file, url: null, caption });
const imageNode = (...images) => ({ type: "image", data: images.map(({ file, caption }) => ({ name: file, url: `https://wiki.test/${file}`, caption: caption ?? "" })) });

test("parseOrganizationImages keeps a single image without caption", () => {
    assert.deepEqual(parseOrganizationImages([img("Flag.png")]), { ImageFile: "Flag.png", OtherImageFiles: [] });
});

test("parseOrganizationImages picks the image whose caption says current, even when it comes second", () => {
    const result = parseOrganizationImages([img("Former.png", "Former Jolly Roger"), img("Current.png", "Current Jolly Roger")]);
    assert.deepEqual(result, { ImageFile: "Current.png", OtherImageFiles: [{ Caption: "Former Jolly Roger", File: "Former.png" }] });
});

test("parseOrganizationImages takes the first image when no caption says current", () => {
    const result = parseOrganizationImages([img("A.png", "Crews 1-3"), img("B.png", "Crews 4-7")]);
    assert.deepEqual(result, { ImageFile: "A.png", OtherImageFiles: [{ Caption: "Crews 4-7", File: "B.png" }] });
});

test("parseOrganizationImages discards NoPicAvailable in any case and extension", () => {
    assert.deepEqual(parseOrganizationImages([img("NoPicAvailable.png")]), { ImageFile: null, OtherImageFiles: [] });
    assert.deepEqual(parseOrganizationImages([img("nopicavailable.JPG")]), { ImageFile: null, OtherImageFiles: [] });
    assert.deepEqual(parseOrganizationImages([img("NoPicAvailable.png"), img("Real.png")]), { ImageFile: "Real.png", OtherImageFiles: [] });
    assert.deepEqual(parseOrganizationImages([]), { ImageFile: null, OtherImageFiles: [] });
    assert.deepEqual(parseOrganizationImages(undefined), { ImageFile: null, OtherImageFiles: [] });
});

test("normalizeOrganization reads the images of every infobox of the page", () => {
    const infoboxes = JSON.stringify([
        { data: [field("first", "Chapter 1")] },
        { data: [imageNode({ file: "Group.png" }), field("extra1", "Luffy", "Captain:")] },
    ]);
    const fields = infoboxLabeledFields(infoboxes);
    const org = normalizeOrganization("Test", "crew", fields, { images: infoboxImages(infoboxes) });
    assert.equal(org.ImageFile, "Group.png");
    assert.deepEqual(org.OtherImageFiles, []);
});

test("normalizeOrganizations gives ImageFile null to a group with only NoPicAvailable", () => {
    const noPic = { title: "Yes Pirates", pageprops: { infoboxes: JSON.stringify([{ data: [field("first", "Chapter 5"), imageNode({ file: "NoPicAvailable.png" })] }]) } };
    const { organizations } = normalizeOrganizations({ crew: [noPic] });
    assert.equal(organizations[0].ImageFile, null);
    assert.deepEqual(organizations[0].OtherImageFiles, []);
});

const orgWith = (id, ImageFile, OtherImageFiles = []) => ({ id, Name: id, ImageFile, OtherImageFiles });

test("mergeOrganizationImages keeps the Image when the file did not change", () => {
    const stored = [{ ...orgWith("a", "A.png"), Image: "https://c/a.png" }];
    const [org] = mergeOrganizationImages([orgWith("a", "A.png")], stored);
    assert.equal(org.Image, "https://c/a.png");
});

test("mergeOrganizationImages drops the Image when the wiki file changed", () => {
    const stored = [{ ...orgWith("a", "Old.png"), Image: "https://c/a.png" }];
    const [org] = mergeOrganizationImages([orgWith("a", "New.png")], stored);
    assert.equal("Image" in org, false);
});

test("mergeOrganizationImages keeps matching other images and leaves new ones without image", () => {
    const stored = [{
        ...orgWith("a", "A.png", [{ Caption: "Former", File: "F.png" }, { Caption: "Old", File: "O-old.png" }]),
        Image: "https://c/a.png",
        OtherImages: [{ Caption: "Former", Image: "https://c/f.png" }, { Caption: "Old", Image: "https://c/o.png" }],
    }];
    const [org] = mergeOrganizationImages(
        [orgWith("a", "A.png", [{ Caption: "Former", File: "F.png" }, { Caption: "Old", File: "O-new.png" }, { Caption: "New", File: "N.png" }])],
        stored
    );
    assert.deepEqual(org.OtherImages, [{ Caption: "Former", Image: "https://c/f.png" }]);
});

test("mergeOrganizationImages leaves a new group without image and tolerates missing stored data", () => {
    const [org] = mergeOrganizationImages([orgWith("n", "N.png")], [{ id: "other", Image: "x" }]);
    assert.equal("Image" in org, false);
    assert.equal("OtherImages" in org, false);
    assert.equal(mergeOrganizationImages([orgWith("n", "N.png")], undefined).length, 1);
});
