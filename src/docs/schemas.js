import { SEARCH_TYPES } from "../schemas/search.schema.js";

// components.schemas of the OpenAPI document: the entities exactly as the API returns them.
// Written by hand (Joi only describes what comes IN). Every entity is closed (`additionalProperties: false`),
// so a field added to a response without being documented here makes test/openapi.test.js fail.

const text = { type: "string" };
const integer = { type: "integer" };
const boolean = { type: "boolean" };
const nullable = (type) => ({ type: [type, "null"] });
const ref = (name) => ({ $ref: `#/components/schemas/${name}` });
const array = (items) => ({ type: "array", items });

// `required` defaults to every property: list the optional ones in `optional`
function entity(description, properties, { optional = [] } = {}) {
    return {
        type: "object",
        description,
        properties,
        required: Object.keys(properties).filter((name) => !optional.includes(name)),
        additionalProperties: false,
    };
}

// { <key>: [items], totalItems, pages, dataPerPage, currentPage }
const pagedList = (description, key, itemName) => entity(description, {
    [key]: array(ref(itemName)),
    totalItems: { ...integer, description: "Items in the whole result (all pages)." },
    pages: { ...integer, description: "Number of pages." },
    dataPerPage: { ...integer, description: "Items in this page." },
    currentPage: integer,
});

const ORIGINAL = "Original image, without the size reduction of the one above (only for images hosted on Cloudinary).";

// Image of an entity: `Image` is the reduced one, `ImageOriginal` appears when the image is on Cloudinary
const imageProperties = {
    Image: { ...nullable("string"), description: "Image URL (reduced for delivery when hosted on Cloudinary)." },
    ImageOriginal: { ...text, description: ORIGINAL },
};

const searchGroup = entity("Matches of one type.", {
    total: { ...integer, description: "Matches found (the items below are the first `limit`)." },
    items: array(ref("SearchItem")),
});

export const componentSchemas = {
    Error: entity("Error body. `errors` lists every validation problem of a 400.", {
        error: text,
        errors: array(text),
    }, { optional: ["errors"] }),

    Chapter: entity("A manga chapter. `Arc`, `ArcId` and `Saga` are computed from the chapter number.", {
        id: text,
        Text: text,
        Chapter: integer,
        Volume: integer,
        CoverCharacters: array(text),
        TotalPagesPerVolume: integer,
        VolumeTitle: text,
        TextJapanese: nullable("string"),
        TextRomaji: nullable("string"),
        Cover: { ...text, description: "Volume cover (reduced for delivery when hosted on Cloudinary)." },
        CoverOriginal: { ...text, description: ORIGINAL },
        ShortSummary: text,
        CoverPageInfo: text,
        coverChapter: text,
        Arc: text,
        ArcId: text,
        Saga: nullable("string"),
    }, { optional: ["TextJapanese", "TextRomaji", "Cover", "CoverOriginal", "ShortSummary", "CoverPageInfo", "coverChapter", "Arc", "ArcId", "Saga"] }),
    ChapterList: pagedList("A page of chapters.", "chapters", "Chapter"),

    VolumeEdition: entity("A release of a volume (Japan or US). Any field can be null when the wiki does not have it yet.", {
        Title: nullable("string"),
        ReleaseDate: { ...nullable("string"), description: "YYYY-MM-DD." },
        Pages: nullable("integer"),
        Isbn: nullable("string"),
    }),
    Volume: entity("A volume. `Chapters` are chapter numbers.", {
        Volume: integer,
        Japan: { anyOf: [ref("VolumeEdition"), { type: "null" }] },
        US: { anyOf: [ref("VolumeEdition"), { type: "null" }] },
        CoverCharacters: array(text),
        Chapters: array(integer),
        Cover: { ...nullable("string"), description: "Cover of the volume (null when none of its chapters has one)." },
        CoverOriginal: { ...text, description: ORIGINAL },
    }, { optional: ["CoverOriginal"] }),
    VolumeList: pagedList("A page of volumes.", "volumes", "Volume"),

    Arc: entity("A story arc. `ChapterEnd` (and `VolumeEnd` / `EpisodeEnd`) is null while the arc is still running.", {
        id: text,
        Arc: text,
        Saga: nullable("string"),
        ChapterStart: integer,
        ChapterEnd: nullable("integer"),
        VolumeStart: nullable("integer"),
        VolumeEnd: nullable("integer"),
        EpisodeStart: nullable("integer"),
        EpisodeEnd: nullable("integer"),
        EpisodeNotes: nullable("string"),
        Summary: nullable("string"),
        KeyPlotPoints: nullable("string"),
        Ongoing: { type: "boolean", description: "True when `ChapterEnd` is null." },
    }),
    ArcList: pagedList("A page of arcs.", "arcs", "Arc"),

    DebutArc: entity("The arc in which the character debuts.", { id: text, Arc: text, Saga: nullable("string") }),
    CharacterDevilFruit: entity("A Devil Fruit of a character (current ones first).", {
        id: text,
        Name: text,
        EnglishName: nullable("string"),
        Meaning: nullable("string"),
        Type: nullable("string"),
        SubType: nullable("string"),
        Current: { type: "boolean", description: "False when the character no longer has the power (for example, it passed to another user)." },
    }),
    CharacterOrganization: entity("A crew or organization a character belongs or belonged to.", {
        id: text,
        Name: text,
        Kind: { type: "string", enum: ["crew", "organization"] },
        Current: { type: "boolean", description: "False for former members." },
    }),
    Character: entity("A manga character with a bounty or a Devil Fruit.", {
        id: text,
        Name: text,
        JapaneseName: nullable("string"),
        RomanizedName: nullable("string"),
        Epithet: nullable("string"),
        Alias: array(text),
        HasBounty: { type: "boolean", description: "True when the wiki has a bounty field (even `Unknown`)." },
        Bounty: { ...nullable("integer"), description: "Current bounty in berries; null when unknown or none." },
        BountyAtLeast: { type: "boolean", description: "True when the bounty is a lower bound (\"at least\")." },
        BountyStars: nullable("integer"),
        Status: text,
        Age: nullable("integer"),
        Birthday: nullable("string"),
        HeightCm: nullable("number"),
        Origin: nullable("string"),
        Affiliations: { ...array(text), description: "Affiliations as written on the wiki." },
        Occupations: array(text),
        DevilFruits: array(ref("CharacterDevilFruit")),
        Organizations: array(ref("CharacterOrganization")),
        DebutChapter: integer,
        DebutEpisode: nullable("integer"),
        DebutArc: { anyOf: [ref("DebutArc"), { type: "null" }] },
    }, { optional: ["HasBounty"] }),
    CharacterList: pagedList("A page of characters.", "characters", "Character"),

    DevilFruitForm: entity("A transformation form of a Devil Fruit.", { Name: text, ...imageProperties }, { optional: ["ImageOriginal"] }),
    DevilFruitUser: entity("A user of a Devil Fruit.", {
        Name: text,
        CharacterId: { ...nullable("string"), description: "Id of the character, when it is in the API." },
        Current: boolean,
        Note: nullable("string"),
    }),
    DevilFruit: entity("A Devil Fruit.", {
        id: text,
        Name: text,
        JapaneseName: nullable("string"),
        EnglishName: nullable("string"),
        Meaning: nullable("string"),
        Type: nullable("string"),
        SubType: nullable("string"),
        DebutChapter: integer,
        DebutEpisode: nullable("integer"),
        FruitDebutChapter: nullable("integer"),
        ...imageProperties,
        Forms: array(ref("DevilFruitForm")),
        Users: array(ref("DevilFruitUser")),
    }, { optional: ["ImageOriginal"] }),
    DevilFruitList: pagedList("A page of Devil Fruits.", "devilFruits", "DevilFruit"),

    OrganizationImage: entity("An extra image of a crew or organization.", { Caption: nullable("string"), ...imageProperties }, { optional: ["ImageOriginal"] }),
    OrganizationLeader: entity("A leader of a crew or organization.", {
        Name: text,
        CharacterId: nullable("string"),
        Role: nullable("string"),
        Current: boolean,
    }),
    OrganizationAffiliation: entity("An organization another one is (or was) affiliated with.", {
        Name: text,
        OrganizationId: nullable("string"),
        Current: boolean,
    }),
    Organization: entity("A crew or organization. Its members are in `GET /api/v1/organizations/{id}/members`.", {
        id: text,
        Name: text,
        Kind: { type: "string", enum: ["crew", "organization"] },
        JapaneseName: nullable("string"),
        RomanizedName: nullable("string"),
        EnglishName: nullable("string"),
        DebutChapter: integer,
        DebutEpisode: nullable("integer"),
        Status: nullable("string"),
        Occupation: nullable("string"),
        Residency: nullable("string"),
        TotalBounty: nullable("integer"),
        TotalBountyAtLeast: boolean,
        ...imageProperties,
        OtherImages: array(ref("OrganizationImage")),
        Ships: array(text),
        Leaders: array(ref("OrganizationLeader")),
        Affiliations: array(ref("OrganizationAffiliation")),
        MemberCount: { ...integer, description: "Current and former members." },
        CurrentMemberCount: integer,
    }, { optional: ["ImageOriginal"] }),
    OrganizationList: pagedList("A page of crews and organizations.", "organizations", "Organization"),

    SearchItem: entity("One match of the global search.", {
        type: { type: "string", enum: SEARCH_TYPES },
        id: { type: ["string", "integer"], description: "Id of the entity (the volume number for volumes)." },
        Name: text,
        match: { ...text, description: "Field that matched (for example `Name` or `Alias`)." },
        url: { ...text, description: "Path of the entity's own endpoint." },
        Image: { ...text, description: "Image, for the types that have one." },
    }, { optional: ["Image"] }),
    SearchGroup: searchGroup,
    SearchResponse: entity("Results of the global search. Only the requested types appear in `results`.", {
        query: text,
        fuzzy: { type: "boolean", description: "True when nothing matched exactly and the typo-tolerant search was used." },
        results: {
            type: "object",
            properties: {
                characters: ref("SearchGroup"),
                devilFruits: ref("SearchGroup"),
                organizations: ref("SearchGroup"),
                arcs: ref("SearchGroup"),
                chapters: ref("SearchGroup"),
                volumes: ref("SearchGroup"),
            },
            additionalProperties: false,
        },
    }),

    ApiIndex: entity("Welcome message with the list of endpoints.", {
        message: text,
        version: text,
        description: text,
        urls: array(entity("An endpoint.", { url: text, description: text, method: text })),
    }),
    Health: entity("The API and its database answer.", {
        status: { type: "string", enum: ["ok"] },
        database: { type: "string", enum: ["json", "postgres"] },
        rateLimit: { type: "string", enum: ["redis", "memory"], description: "Where the identity-layer rate limit counters live right now." },
        uptime: { ...integer, description: "Seconds since the process started." },
        version: text,
    }),
    HealthError: entity("The database did not answer.", {
        status: { type: "string", enum: ["error"] },
        database: { type: "string", enum: ["json", "postgres"] },
    }),

    User: entity("The logged-in person.", {
        id: { type: "string", format: "uuid" },
        login: text,
        avatarUrl: nullable("string"),
        role: { type: "string", enum: ["user", "admin"] },
    }),
    ApiKeySummary: entity("An active API key. The full key is never shown again.", {
        id: { type: "string", format: "uuid" },
        name: text,
        prefix: { ...text, description: "Start of the key (`op_live_` and 6 characters), to recognise it." },
        createdAt: { type: "string", format: "date-time" },
        lastUsedAt: { type: ["string", "null"], format: "date-time" },
    }),
    ApiKeyList: entity("The active keys of the logged-in person.", { keys: array(ref("ApiKeySummary")) }),
    ApiKeyCreated: entity("A new API key. `key` is the only place the full key ever appears.", {
        id: { type: "string", format: "uuid" },
        name: text,
        prefix: text,
        createdAt: { type: "string", format: "date-time" },
        key: { ...text, description: "The full key. Shown once: copy it now.", examples: ["op_live_NOT-A-REAL-KEY"] },
    }),
};
