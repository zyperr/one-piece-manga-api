import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { sql } from "kysely";
import { createDb } from "../src/db/connection.js";
import { runMigrations } from "../src/db/migrate.js";
import { seedDatabase } from "../src/db/seed.js";
import { createJsonStore } from "../src/repositories/jsonStore.js";
import { createChaptersRepository as createJsonChapters } from "../src/repositories/chapters.repository.js";
import { createVolumesRepository as createJsonVolumes } from "../src/repositories/volumes.repository.js";
import { createArcsRepository as createJsonArcs } from "../src/repositories/arcs.repository.js";
import { createCharactersRepository as createJsonCharacters } from "../src/repositories/characters.repository.js";
import { createDevilFruitsRepository as createJsonDevilFruits } from "../src/repositories/devilFruits.repository.js";
import { createOrganizationsRepository as createJsonOrganizations } from "../src/repositories/organizations.repository.js";
import { createChaptersRepository as createPgChapters } from "../src/repositories/postgres/chapters.repository.js";
import { createVolumesRepository as createPgVolumes } from "../src/repositories/postgres/volumes.repository.js";
import { createArcsRepository as createPgArcs } from "../src/repositories/postgres/arcs.repository.js";
import { createCharactersRepository as createPgCharacters } from "../src/repositories/postgres/characters.repository.js";
import { createDevilFruitsRepository as createPgDevilFruits } from "../src/repositories/postgres/devilFruits.repository.js";
import { createOrganizationsRepository as createPgOrganizations } from "../src/repositories/postgres/organizations.repository.js";
import { createUsersRepository as createPgUsers } from "../src/repositories/postgres/users.repository.js";
import { createSessionsRepository as createPgSessions } from "../src/repositories/postgres/sessions.repository.js";
import { createApiKeysRepository as createPgApiKeys } from "../src/repositories/postgres/apiKeys.repository.js";
import { createMemoryAuthRepositories } from "./helpers/memoryAuthRepositories.js";

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const skip = !TEST_DATABASE_URL;

const fixture = {
    Chapters: [
        {
            id: "11111111-1111-4111-8111-111111111111",
            Text: "Romance Dawn",
            Chapter: 1,
            Volume: 1,
            CoverCharacters: ["Monkey D. Luffy"],
            TotalPagesPerVolume: 216,
            VolumeTitle: "Romance Dawn",
            TextJapanese: "冒険の夜明け",
            TextRomaji: "Bōken no Yoake",
            Cover: "https://img.example/v1.png",
        },
        {
            id: "22222222-2222-4222-8222-222222222222",
            Text: "They Call Him Straw Hat Luffy",
            Chapter: 2,
            Volume: 1,
            CoverCharacters: ["Monkey D. Luffy"],
            TotalPagesPerVolume: 216,
            VolumeTitle: "Romance Dawn",
            TextJapanese: null,
            TextRomaji: null,
        },
        {
            id: "33333333-3333-4333-8333-333333333333",
            Text: "Pirate Hunter Zoro",
            Chapter: 3,
            Volume: 2,
            CoverCharacters: ["Roronoa Zoro"],
            TotalPagesPerVolume: 200,
            VolumeTitle: "Buggy",
            TextJapanese: null,
            TextRomaji: null,
            ShortSummary: "Zoro joins.",
        },
    ],
    Volumes: [
        {
            Volume: 2,
            Japan: { Title: "JP 2", ReleaseDate: "1998-04-03", Pages: 200, Isbn: "123" },
            US: null,
            CoverCharacters: ["Roronoa Zoro"],
            Chapters: [3],
        },
        {
            Volume: 1,
            Japan: { Title: "JP 1", ReleaseDate: "1997-12-24", Pages: 216, Isbn: "456" },
            US: { Title: "Romance Dawn", ReleaseDate: "2003-06-30", Pages: 216, Isbn: "789" },
            CoverCharacters: ["Monkey D. Luffy"],
            Chapters: [1, 2],
        },
    ],
    Arcs: [
        {
            id: "orange-town",
            Arc: "Orange Town Arc",
            Saga: "East Blue",
            ChapterStart: 3,
            ChapterEnd: null,
            VolumeStart: 2,
            VolumeEnd: null,
            EpisodeStart: 4,
            EpisodeEnd: null,
            EpisodeNotes: null,
            Summary: "Orange Town",
            KeyPlotPoints: null,
        },
        {
            id: "romance-dawn",
            Arc: "Romance Dawn Arc",
            Saga: "East Blue",
            ChapterStart: 1,
            ChapterEnd: 2,
            VolumeStart: 1,
            VolumeEnd: 1,
            EpisodeStart: 1,
            EpisodeEnd: 3,
            EpisodeNotes: null,
            Summary: "Romance Dawn",
            KeyPlotPoints: "Luffy sets sail",
        },
    ],
    Characters: [
        {
            id: "sabo",
            Name: "Sabo",
            JapaneseName: "サボ",
            RomanizedName: "Sabo",
            Epithet: "Flame Emperor",
            Alias: ["Lucy"],
            HasBounty: true,
            Bounty: 602000000,
            BountyAtLeast: false,
            BountyStars: null,
            Status: "Alive",
            Age: 22,
            Birthday: "March 20th",
            HeightCm: 187,
            Origin: "East Blue",
            Affiliations: ["Revolutionary Army"],
            Occupations: ["Chief of Staff"],
            DebutChapter: 583,
            DebutEpisode: 494,
        },
        {
            id: "portgas-d-ace",
            Name: "Portgas D. Ace",
            JapaneseName: null,
            RomanizedName: null,
            Epithet: "Fire Fist",
            Alias: [],
            HasBounty: true,
            Bounty: 550000000,
            BountyAtLeast: false,
            BountyStars: null,
            Status: "Deceased",
            Age: 20,
            Birthday: "January 1st",
            HeightCm: 185,
            Origin: "South Blue",
            Affiliations: ["Whitebeard Pirates"],
            Occupations: ["Pirate"],
            DebutChapter: 154,
            DebutEpisode: 91,
        },
        {
            id: "monkey-d-luffy",
            Name: "Monkey D. Luffy",
            JapaneseName: null,
            RomanizedName: null,
            Epithet: "Straw Hat Luffy",
            Alias: ["Lucy"],
            HasBounty: true,
            Bounty: 3000000000,
            BountyAtLeast: false,
            BountyStars: null,
            Status: "Alive",
            Age: 19,
            Birthday: "May 5th",
            HeightCm: 174,
            Origin: "East Blue",
            Affiliations: ["Straw Hat Pirates"],
            Occupations: ["Pirate Captain"],
            DebutChapter: 1,
            DebutEpisode: 1,
        },
    ],
    DevilFruits: [
        {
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
            Image: "https://res.cloudinary.com/demo/image/upload/v1/devil-fruits/mera-mera-no-mi.png",
            Forms: [],
            ImageFile: "Mera Mera no Mi Infobox.png", // scraper leftover: must not reach the repositories
            Users: [
                { Name: "Sabo", CharacterId: "sabo", Current: true, Note: null },
                { Name: "Portgas D. Ace", CharacterId: "portgas-d-ace", Current: false, Note: null },
                { Name: "Unmatched Person", CharacterId: null, Current: false, Note: null },
            ],
        },
        {
            id: "gomu-gomu-no-mi",
            Name: "Gomu Gomu no Mi",
            JapaneseName: "ゴムゴムの実",
            EnglishName: "Gum-Gum Fruit",
            Meaning: "Rubber",
            Type: "Zoan",
            SubType: "Mythical",
            DebutChapter: 1,
            DebutEpisode: 4,
            FruitDebutChapter: 1,
            Image: null,
            Forms: [{ Name: "Gear Fifth", Image: "https://res.cloudinary.com/demo/image/upload/v1/devil-fruits/gomu-gomu-no-mi-gear-fifth.png" }],
            Users: [
                { Name: "Monkey D. Luffy", CharacterId: "monkey-d-luffy", Current: true, Note: null },
            ],
        },
    ],
    Organizations: [
        {
            id: "revolutionary-army",
            Name: "Revolutionary Army",
            Kind: "organization",
            JapaneseName: "革命軍",
            RomanizedName: "Kakumeigun",
            EnglishName: "Revolutionary Army",
            DebutChapter: 100,
            DebutEpisode: 53,
            Status: "Active",
            Occupation: "Revolutionaries",
            Residency: null,
            TotalBounty: null,
            TotalBountyAtLeast: false,
            Image: "https://res.cloudinary.com/demo/image/upload/v1/organizations/revolutionary-army.png",
            ImageFile: "Revolutionary Army Flag.png", // scraper leftover: must not reach the repositories
            OtherImageFiles: [{ Caption: "Former Flag", File: "Former Flag.png" }],
            OtherImages: [{ Caption: "Former Flag", Image: "https://res.cloudinary.com/demo/image/upload/v1/organizations/revolutionary-army-former-flag.png" }],
            Ships: [],
            Leaders: [{ Name: "Monkey D. Dragon", CharacterId: null, Role: "Leader", Current: true }],
            Affiliations: [],
            Members: [
                { CharacterId: "sabo", Current: true, Note: null },
                { CharacterId: "portgas-d-ace", Current: false, Note: "former" },
                { CharacterId: "missing-character", Current: true, Note: null },
            ],
        },
        {
            id: "straw-hat-pirates",
            Name: "Straw Hat Pirates",
            Kind: "crew",
            JapaneseName: null,
            RomanizedName: null,
            EnglishName: null,
            DebutChapter: 1,
            DebutEpisode: 1,
            Status: null,
            Occupation: "Pirate",
            Residency: null,
            TotalBounty: 8816001000,
            TotalBountyAtLeast: true,
            Ships: ["Going Merry", "Thousand Sunny"],
            Leaders: [{ Name: "Monkey D. Luffy", CharacterId: "monkey-d-luffy", Role: "Captain", Current: true }],
            Affiliations: [{ Name: "Revolutionary Army", OrganizationId: "revolutionary-army", Current: false }],
            Members: [{ CharacterId: "monkey-d-luffy", Current: true, Note: null }],
        },
        {
            id: "ace-pirates",
            Name: "Spade Pirates",
            Kind: "crew",
            DebutChapter: 154,
            Ships: [],
            Members: [{ CharacterId: "portgas-d-ace", Current: true, Note: "Seraphim" }],
        },
    ],
};

let db, jsonRepos, pgRepos;

before(async () => {
    if (skip) return;
    db = createDb(TEST_DATABASE_URL);
    await runMigrations(db);
    await sql`TRUNCATE api_keys, sessions, users, organization_members, organizations, devil_fruit_users, devil_fruits, characters, arcs, volumes, chapters RESTART IDENTITY CASCADE`.execute(db);
    await seedDatabase(db, fixture);
    // Run seed a second time to verify idempotency
    await seedDatabase(db, fixture);

    const dir = await mkdtemp(path.join(os.tmpdir(), "op-pg-int-"));
    const file = path.join(dir, "data.json");
    await writeFile(file, JSON.stringify(fixture));
    const store = createJsonStore(file);

    jsonRepos = {
        chapters: createJsonChapters(store),
        volumes: createJsonVolumes(store),
        arcs: createJsonArcs(store),
        characters: createJsonCharacters(store),
        devilFruits: createJsonDevilFruits(store),
        organizations: createJsonOrganizations(store),
    };
    pgRepos = {
        chapters: createPgChapters(db),
        volumes: createPgVolumes(db),
        arcs: createPgArcs(db),
        characters: createPgCharacters(db),
        devilFruits: createPgDevilFruits(db),
        organizations: createPgOrganizations(db),
    };
});

after(async () => {
    await db?.destroy();
});

test("postgres chapters repository matches JSON repository and rejects duplicate chapter with 409", { skip }, async () => {
    assert.deepEqual(await pgRepos.chapters.findAll(), await jsonRepos.chapters.findAll());
    assert.deepEqual(
        await pgRepos.chapters.findById("11111111-1111-4111-8111-111111111111"),
        await jsonRepos.chapters.findById("11111111-1111-4111-8111-111111111111")
    );
    assert.equal(await pgRepos.chapters.findById("nope"), undefined);
    assert.deepEqual(await pgRepos.chapters.findByVolume(1), await jsonRepos.chapters.findByVolume(1));
    assert.deepEqual(await pgRepos.chapters.findByChapterNumber(2), await jsonRepos.chapters.findByChapterNumber(2));
    assert.deepEqual(await pgRepos.chapters.findByRange(1, 2), await jsonRepos.chapters.findByRange(1, 2));
    assert.deepEqual(await pgRepos.chapters.findByRange(2, null), await jsonRepos.chapters.findByRange(2, null));

    const extra = {
        id: "44444444-4444-4444-8444-444444444444",
        Text: "Extra Chapter",
        Chapter: 999,
        Volume: 99,
        CoverCharacters: ["Luffy"],
        TotalPagesPerVolume: 200,
        VolumeTitle: "Extra",
        TextJapanese: null,
        TextRomaji: null,
    };
    assert.deepEqual(await pgRepos.chapters.create(extra), extra);
    await assert.rejects(() => pgRepos.chapters.create({ ...extra, id: "55555555-5555-4555-8555-555555555555" }), {
        status: 409,
        message: "Chapter 999 already exists",
    });
});

test("postgres volumes repository matches JSON repository", { skip }, async () => {
    assert.deepEqual(await pgRepos.volumes.findAll(), await jsonRepos.volumes.findAll());
    assert.deepEqual(await pgRepos.volumes.findByNumber(1), await jsonRepos.volumes.findByNumber(1));
    assert.equal(await pgRepos.volumes.findByNumber(999), undefined);
});

test("postgres arcs repository matches JSON repository", { skip }, async () => {
    assert.deepEqual(await pgRepos.arcs.findAll(), await jsonRepos.arcs.findAll());
    assert.deepEqual(await pgRepos.arcs.findById("romance-dawn"), await jsonRepos.arcs.findById("romance-dawn"));
    assert.equal(await pgRepos.arcs.findById("missing"), undefined);
});

test("postgres repositories treat SQL injection payloads as plain ids", { skip }, async () => {
    const payload = "x'; DROP TABLE chapters; --";
    assert.equal(await pgRepos.characters.findById(payload), undefined);
    assert.equal(await pgRepos.chapters.findById(payload), undefined);
    const table = await sql`SELECT to_regclass('public.chapters') AS name`.execute(db);
    assert.equal(table.rows[0].name, "chapters");
});

test("postgres characters repository matches JSON repository including DevilFruits", { skip }, async () => {
    assert.deepEqual(await pgRepos.characters.findAll(), await jsonRepos.characters.findAll());
    assert.deepEqual(await pgRepos.characters.findById("sabo"), await jsonRepos.characters.findById("sabo"));
    assert.deepEqual(await pgRepos.characters.findById("portgas-d-ace"), await jsonRepos.characters.findById("portgas-d-ace"));
    assert.equal(await pgRepos.characters.findById("missing"), undefined);
});

test("postgres devil fruits repository matches JSON repository (Users in order, Image and Forms)", { skip }, async () => {
    assert.deepEqual(await pgRepos.devilFruits.findAll(), await jsonRepos.devilFruits.findAll());
    assert.deepEqual(await pgRepos.devilFruits.findById("mera-mera-no-mi"), await jsonRepos.devilFruits.findById("mera-mera-no-mi"));
    assert.deepEqual(await pgRepos.devilFruits.findById("gomu-gomu-no-mi"), await jsonRepos.devilFruits.findById("gomu-gomu-no-mi"));
    assert.equal(await pgRepos.devilFruits.findById("missing"), undefined);
    assert.equal(await pgRepos.devilFruits.findById("x'; DROP TABLE devil_fruits; --"), undefined);
});

test("postgres characters repository gives Organizations from the memberships (current first, then by name)", { skip }, async () => {
    const ace = await pgRepos.characters.findById("portgas-d-ace");
    assert.deepEqual(ace.Organizations, [
        { id: "ace-pirates", Name: "Spade Pirates", Kind: "crew", Current: true },
        { id: "revolutionary-army", Name: "Revolutionary Army", Kind: "organization", Current: false },
    ]);
    assert.deepEqual(ace.Organizations, (await jsonRepos.characters.findById("portgas-d-ace")).Organizations);
});

test("postgres organizations repository matches JSON repository (counts without the Members list)", { skip }, async () => {
    assert.deepEqual(await pgRepos.organizations.findAll(), await jsonRepos.organizations.findAll());
    for (const id of ["revolutionary-army", "straw-hat-pirates", "ace-pirates"]) {
        assert.deepEqual(await pgRepos.organizations.findById(id), await jsonRepos.organizations.findById(id));
    }
    const army = await pgRepos.organizations.findById("revolutionary-army");
    // the member of a character that is not in the database is skipped by the seed
    assert.equal(army.MemberCount, 2);
    assert.equal(army.CurrentMemberCount, 1);
    assert.equal("Members" in army, false);
    // Image and OtherImages travel through the database; the scraper files do not
    assert.equal(army.Image, "https://res.cloudinary.com/demo/image/upload/v1/organizations/revolutionary-army.png");
    assert.deepEqual(army.OtherImages, [{ Caption: "Former Flag", Image: "https://res.cloudinary.com/demo/image/upload/v1/organizations/revolutionary-army-former-flag.png" }]);
    assert.equal("ImageFile" in army || "OtherImageFiles" in army, false);
    const noImage = await pgRepos.organizations.findById("straw-hat-pirates");
    assert.equal(noImage.Image, null);
    assert.deepEqual(noImage.OtherImages, []);
    assert.equal(await pgRepos.organizations.findById("missing"), undefined);
    assert.equal(await pgRepos.organizations.findById("x'; DROP TABLE organizations; --"), undefined);
});

test("seed replaces the members of an organization", { skip }, async () => {
    const [army] = fixture.Organizations;
    await seedDatabase(db, { ...fixture, Organizations: [{ ...army, Members: [{ CharacterId: "sabo", Current: false, Note: "former" }] }] });
    const members = await db.selectFrom("organization_members").select(["character_id", "is_current"]).where("organization_id", "=", army.id).execute();
    assert.deepEqual(members, [{ character_id: "sabo", is_current: false }]);
    await seedDatabase(db, fixture); // back to the fixture for the other tests
    assert.equal((await pgRepos.organizations.findById(army.id)).MemberCount, 2);
});

test("seed keeps the existing id when a chapter created by POST reappears in the document with another id", { skip }, async () => {
    const original = {
        id: "66666666-6666-4666-8666-666666666666",
        Text: "Created by POST",
        Chapter: 9999,
        Volume: 99,
        CoverCharacters: ["Luffy"],
        TotalPagesPerVolume: 200,
        VolumeTitle: "Extra",
        TextJapanese: null,
        TextRomaji: null,
    };
    await pgRepos.chapters.create(original);

    const document = {
        Chapters: [{ ...original, id: "77777777-7777-4777-8777-777777777777", Text: "Scraped text" }],
    };
    await seedDatabase(db, document);

    const rows = await db.selectFrom("chapters").select(["id", "text"]).where("chapter", "=", 9999).execute();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].id, original.id);
    assert.equal(rows[0].text, "Scraped text");
});

// users and sessions: the same scenario against the in-memory repositories and the Postgres ones
async function authScenario({ usersRepository, sessionsRepository }) {
    const first = await usersRepository.upsertFromGithub({ githubId: 583231, login: "octocat", avatarUrl: "https://avatars.example/1", role: "user" });
    const again = await usersRepository.upsertFromGithub({ githubId: 583231, login: "octocat-renamed", avatarUrl: null, role: "admin" });
    const day = 24 * 60 * 60 * 1000;
    await sessionsRepository.create({ idHash: "hash-valid", userId: first.id, expiresAt: new Date(Date.now() + day) });
    await sessionsRepository.create({ idHash: "hash-expired", userId: first.id, expiresAt: new Date(Date.now() - day) });
    return {
        sameId: first.id === again.id,
        again: { ...again, id: "<id>" },
        found: (await usersRepository.findById(first.id))?.login,
        missing: await usersRepository.findById("00000000-0000-4000-8000-000000000000"),
        valid: (await sessionsRepository.findValid("hash-valid"))?.user && { ...(await sessionsRepository.findValid("hash-valid")).user, id: "<id>" },
        expired: await sessionsRepository.findValid("hash-expired"),
        unknown: await sessionsRepository.findValid("nope"),
        userId: first.id,
    };
}

test("postgres users and sessions repositories match the in-memory ones", { skip }, async () => {
    const memory = await authScenario(createMemoryAuthRepositories());
    const postgres = await authScenario({ usersRepository: createPgUsers(db), sessionsRepository: createPgSessions(db) });
    const { userId: _memoryId, ...memoryRest } = memory;
    const { userId: _pgId, ...postgresRest } = postgres;
    assert.deepEqual(postgresRest, memoryRest);
    assert.equal(postgres.sameId, true);
    assert.equal(postgres.expired, undefined);
    assert.equal(postgres.valid.role, "admin");
});

test("postgres sessions: deleteExpiredForUser removes only expired ones and deleting the user deletes its sessions", { skip }, async () => {
    const users = createPgUsers(db);
    const sessions = createPgSessions(db);
    const user = await users.upsertFromGithub({ githubId: 999001, login: "cascade-user", avatarUrl: null, role: "user" });
    const hour = 60 * 60 * 1000;
    await sessions.create({ idHash: "c-valid", userId: user.id, expiresAt: new Date(Date.now() + hour) });
    await sessions.create({ idHash: "c-expired", userId: user.id, expiresAt: new Date(Date.now() - hour) });

    await sessions.deleteExpiredForUser(user.id);
    const left = await db.selectFrom("sessions").select("id_hash").where("user_id", "=", user.id).execute();
    assert.deepEqual(left, [{ id_hash: "c-valid" }]);

    await sessions.delete("c-valid");
    assert.equal(await sessions.findValid("c-valid"), undefined);

    await sessions.create({ idHash: "c-again", userId: user.id, expiresAt: new Date(Date.now() + hour) });
    await users.deleteById(user.id);
    assert.equal(await users.findById(user.id), undefined);
    assert.equal(await sessions.findValid("c-again"), undefined);
    assert.equal((await db.selectFrom("sessions").select("id_hash").where("user_id", "=", user.id).execute()).length, 0);
});

test("postgres sessions: deleteExpired removes only the expired ones (of every user) and says how many, like the in-memory one", { skip }, async () => {
    const hour = 60 * 60 * 1000;
    const scenario = async ({ usersRepository, sessionsRepository, list }) => {
        const first = await usersRepository.upsertFromGithub({ githubId: 999101, login: "sweep-one", avatarUrl: null, role: "user" });
        const second = await usersRepository.upsertFromGithub({ githubId: 999102, login: "sweep-two", avatarUrl: null, role: "user" });
        const at = new Date();
        await sessionsRepository.create({ idHash: "s-valid-1", userId: first.id, expiresAt: new Date(at.getTime() + hour) });
        await sessionsRepository.create({ idHash: "s-valid-2", userId: second.id, expiresAt: new Date(at.getTime() + hour) });
        await sessionsRepository.create({ idHash: "s-old-1", userId: first.id, expiresAt: new Date(at.getTime() - hour) });
        await sessionsRepository.create({ idHash: "s-old-2", userId: second.id, expiresAt: new Date(at.getTime() - 1) });
        const removed = await sessionsRepository.deleteExpired(at);
        const again = await sessionsRepository.deleteExpired(at);
        return { removed, again, left: (await list([first.id, second.id])).sort() };
    };
    const memory = createMemoryAuthRepositories();
    const memoryResult = await scenario({ ...memory, list: async () => [...memory.sessions.keys()] });
    // deleteExpired sweeps every user: start from an empty table so sessions left by earlier tests are not counted
    await db.deleteFrom("sessions").execute();
    const users = createPgUsers(db);
    const sessions = createPgSessions(db);
    const pgResult = await scenario({
        usersRepository: users,
        sessionsRepository: sessions,
        list: async (ids) => (await db.selectFrom("sessions").select("id_hash").where("user_id", "in", ids).execute()).map((row) => row.id_hash),
    });
    assert.deepEqual(memoryResult, { removed: 2, again: 0, left: ["s-valid-1", "s-valid-2"] });
    assert.deepEqual(pgResult, memoryResult);
});

// API keys and role sync: the same scenario against the in-memory repositories and the Postgres ones.
// Only fake hashes here ("hash-...") and ids from the scenario: nothing real.
async function apiKeysScenario({ usersRepository, apiKeysRepository }) {
    const day = 24 * 60 * 60 * 1000;
    const owner = await usersRepository.upsertFromGithub({ githubId: 700001, login: "key-owner", avatarUrl: null, role: "user" });
    const other = await usersRepository.upsertFromGithub({ githubId: 700002, login: "key-other", avatarUrl: null, role: "user" });
    const first = await apiKeysRepository.createWithLimit({ userId: owner.id, name: "first", prefix: "op_live_aaaaaa", keyHash: "hash-1" }, 2);
    await new Promise((resolve) => setTimeout(resolve, 5)); // distinct created_at, so the order is defined
    const second = await apiKeysRepository.createWithLimit({ userId: owner.id, name: "second", prefix: "op_live_bbbbbb", keyHash: "hash-2" }, 2);
    const third = await apiKeysRepository.createWithLimit({ userId: owner.id, name: "third", prefix: "op_live_cccccc", keyHash: "hash-3" }, 2);
    const listed = await apiKeysRepository.listActive(owner.id);
    const foreignRevoke = await apiKeysRepository.revoke(first.id, other.id);
    const ownRevoke = await apiKeysRepository.revoke(first.id, owner.id);
    const revokeAgain = await apiKeysRepository.revoke(first.id, owner.id);
    const afterRevoke = await apiKeysRepository.createWithLimit({ userId: owner.id, name: "fourth", prefix: "op_live_dddddd", keyHash: "hash-4" }, 2);
    const touchedAt = new Date(Date.now() - day);
    await apiKeysRepository.touchLastUsed(second.id, touchedAt);
    return {
        firstKeys: Object.keys(first).sort(),
        third,
        listed: listed.map((key) => ({ name: key.name, prefix: key.prefix, lastUsedAt: key.lastUsedAt, keys: Object.keys(key).sort() })),
        foreignRevoke,
        ownRevoke,
        revokeAgain,
        afterRevokeName: afterRevoke?.name,
        revokedFound: await apiKeysRepository.findActiveByHash("hash-1"),
        unknownFound: await apiKeysRepository.findActiveByHash("hash-nope"),
        found: { ...(await apiKeysRepository.findActiveByHash("hash-2")), keyId: "<id>", userId: "<id>", lastUsedAt: touchedAt.getTime() === (await apiKeysRepository.findActiveByHash("hash-2")).lastUsedAt.getTime() },
        noOwner: await apiKeysRepository.createWithLimit({ userId: "00000000-0000-4000-8000-000000000000", name: "x", prefix: "op_live_eeeeee", keyHash: "hash-5" }, 2),
        ownerId: owner.id,
        secondId: second.id,
    };
}

test("postgres API keys repository matches the in-memory one", { skip }, async () => {
    const memory = await apiKeysScenario(createMemoryAuthRepositories());
    const postgres = await apiKeysScenario({ usersRepository: createPgUsers(db), apiKeysRepository: createPgApiKeys(db) });
    const strip = ({ third, ownerId: _o, secondId: _s, ...rest }) => ({ ...rest, third: third && { name: third.name, prefix: third.prefix } });
    assert.deepEqual(strip(postgres), strip(memory));
    assert.equal(postgres.third, null); // limit of 2 reached
    assert.equal(postgres.revokedFound, undefined);
    assert.equal(postgres.afterRevokeName, "fourth");
    assert.deepEqual(postgres.firstKeys, ["createdAt", "id", "name", "prefix"]);
    assert.deepEqual(postgres.listed.map((key) => key.name), ["second", "first"]); // newest first
});

test("postgres API keys: two simultaneous creations never exceed the limit", { skip }, async () => {
    const users = createPgUsers(db);
    const keys = createPgApiKeys(db);
    const user = await users.upsertFromGithub({ githubId: 700010, login: "race-user", avatarUrl: null, role: "user" });
    const results = await Promise.all([1, 2, 3, 4].map((n) => keys.createWithLimit({ userId: user.id, name: `race-${n}`, prefix: "op_live_rrrrrr", keyHash: `race-hash-${n}` }, 2)));
    assert.equal(results.filter(Boolean).length, 2);
    assert.equal((await keys.listActive(user.id)).length, 2);
});

test("postgres API keys: deleting the user deletes its keys, and findActiveByHash gives the current role", { skip }, async () => {
    const users = createPgUsers(db);
    const keys = createPgApiKeys(db);
    const user = await users.upsertFromGithub({ githubId: 700020, login: "cascade-keys", avatarUrl: null, role: "admin" });
    const created = await keys.createWithLimit({ userId: user.id, name: "k", prefix: "op_live_kkkkkk", keyHash: "cascade-hash" }, 5);
    assert.equal((await keys.findActiveByHash("cascade-hash")).role, "admin");
    await users.upsertFromGithub({ githubId: 700020, login: "cascade-keys", avatarUrl: null, role: "user" });
    assert.equal((await keys.findActiveByHash("cascade-hash")).role, "user");
    await users.deleteById(user.id);
    assert.equal(await keys.findActiveByHash("cascade-hash"), undefined);
    assert.equal((await db.selectFrom("api_keys").select("id").where("id", "=", created.id).execute()).length, 0);
});

test("syncRoles: Postgres matches memory and demotes an admin that left ADMIN_GITHUB_IDS", { skip }, async () => {
    const scenario = async (usersRepository) => {
        const a = await usersRepository.upsertFromGithub({ githubId: 710001, login: "sync-a", avatarUrl: null, role: "admin" });
        const b = await usersRepository.upsertFromGithub({ githubId: 710002, login: "sync-b", avatarUrl: null, role: "user" });
        const c = await usersRepository.upsertFromGithub({ githubId: 710003, login: "sync-c", avatarUrl: null, role: "user" });
        const changed = await usersRepository.syncRoles([710002, 710003]); // a leaves the list, b joins, c is already user -> admin
        const unchanged = await usersRepository.syncRoles([710002, 710003]);
        const roles = [(await usersRepository.findById(a.id)).role, (await usersRepository.findById(b.id)).role, (await usersRepository.findById(c.id)).role];
        const emptied = await usersRepository.syncRoles([]);
        return { changed, unchanged, roles, emptied, finalRoles: [(await usersRepository.findById(b.id)).role, (await usersRepository.findById(c.id)).role] };
    };
    // a clean table, so the counts only include this scenario (the test database is throwaway)
    await db.deleteFrom("users").execute();
    const memory = await scenario(createMemoryAuthRepositories().usersRepository);
    const postgres = await scenario(createPgUsers(db));
    assert.deepEqual(postgres, memory);
    assert.deepEqual(postgres.roles, ["user", "admin", "admin"]);
    assert.equal(postgres.unchanged, 0);
    assert.deepEqual(postgres.finalRoles, ["user", "user"]);
});
