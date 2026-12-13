import { joiToParameters, joiToRequestBody } from "./joiToOpenApi.js";
import { componentSchemas } from "./schemas.js";
import { SEARCH_TYPES, searchQuerySchema } from "../schemas/search.schema.js";
import { listQuerySchema, chapterBodySchema } from "../schemas/chapters.schema.js";
import { volumeListQuerySchema, volumeParamsSchema } from "../schemas/volumes.schema.js";
import { arcListQuerySchema, arcParamsSchema, arcChaptersQuerySchema } from "../schemas/arcs.schema.js";
import { characterListQuerySchema, characterParamsSchema, arcCharactersQuerySchema, organizationMembersQuerySchema } from "../schemas/characters.schema.js";
import { devilFruitListQuerySchema, devilFruitParamsSchema } from "../schemas/devilFruits.schema.js";
import { organizationListQuerySchema, organizationParamsSchema } from "../schemas/organizations.schema.js";
import { callbackQuerySchema } from "../schemas/auth.schema.js";
import { keyBodySchema, keyParamsSchema } from "../schemas/account.schema.js";

// The OpenAPI 3.1 document, built once when the app starts (not per request).
// Parameters and request bodies are generated from the Joi schemas (./joiToOpenApi.js); the responses are the
// hand-written entities of ./schemas.js. test/openapi.test.js checks that every route of the Express app is here
// (and the other way round) and that real responses fit these schemas.

const BROWSER_USE = "Browser use (session cookie): this endpoint belongs to the login flow and the /account page, not to API clients.";

const schemaRef = (name) => ({ $ref: `#/components/schemas/${name}` });
const responseRef = (name) => ({ $ref: `#/components/responses/${name}` });
const headerRef = (name) => ({ $ref: `#/components/headers/${name}` });
const json = (schemaName) => ({ "application/json": { schema: schemaRef(schemaName) } });
const html = { "text/html": { schema: { type: "string" } } };

const errorResponse = (description) => ({ description, content: json("Error") });

// Every limited answer carries these three headers (see src/middlewares/rateLimit.js)
const rateLimitHeaders = {
    "RateLimit-Limit": headerRef("RateLimitLimit"),
    "RateLimit-Remaining": headerRef("RateLimitRemaining"),
    "RateLimit-Reset": headerRef("RateLimitReset"),
};

const success = (description, content) => ({ description, headers: rateLimitHeaders, ...(content && { content }) });
const noContent = (description) => success(description);

// ---------- text of the parameters (what Joi cannot say) ----------

const pagination = {
    page: "Page number, starting at 1. A page past the last one answers 404.",
    perPage: "Items per page.",
};
const sortCharacters = "`name` (A to Z) or `bounty` (highest first; characters without a bounty last).";
const characterListText = {
    ...pagination,
    name: "Case-insensitive part of the name, epithet or an alias.",
    status: "Status, case-insensitive (for example `Alive` or `Deceased`).",
    devilFruit: "`true`: only characters with a Devil Fruit. `false`: only those without one.",
    affiliation: "Case-insensitive part of an affiliation, as written on the wiki.",
    fruit: "Id of a Devil Fruit (for example `gomu-gomu-no-mi`). An unknown id answers 404.",
    fruitType: "Type of one of their Devil Fruits.",
    arc: "Id of an arc: only the characters that debut in it. An unknown id answers 404.",
    organization: "Id of a crew or organization: only its members. An unknown id answers 404.",
    saga: "Name of a saga (case-insensitive): only the characters that debut in it.",
    minBounty: "Minimum bounty in berries. Characters without a bounty never match. Must be less than or equal to `maxBounty`.",
    maxBounty: "Maximum bounty in berries. Characters without a bounty never match. Must be greater than or equal to `minBounty`.",
    sort: sortCharacters,
};
const idText = {
    chapter: "Id of the chapter (as returned in `id`).",
    arc: "Id of the arc: lowercase words joined by hyphens (for example `romance-dawn`).",
    character: "Id of the character: lowercase words joined by hyphens (for example `monkey-d-luffy`).",
    devilFruit: "Id of the Devil Fruit: lowercase words joined by hyphens (for example `mera-mera-no-mi`).",
    organization: "Id of the crew or organization: lowercase words joined by hyphens (for example `straw-hat-pirates`).",
};
const pathParameters = (schema, text) => joiToParameters(schema, "path", { descriptions: text });
const queryParameters = (schema, descriptions = {}) => joiToParameters(schema, "query", { descriptions: { ...pagination, ...descriptions } });

// ---------- operations ----------

// An operation of /api/v1: anonymous or with an API key, so it can also answer 400 (key in the URL), 401 and 503 (keys not available)
function dataOperation({ tag, operationId, summary, description, parameters, ok, notFound }) {
    return {
        tags: [tag],
        operationId,
        summary,
        description,
        security: [{}, { ApiKeyAuth: [] }],
        parameters,
        responses: {
            200: success(ok.description, json(ok.schema)),
            400: responseRef("BadRequest"),
            401: responseRef("InvalidApiKey"),
            ...(notFound && { 404: errorResponse(notFound) }),
            429: responseRef("TooManyRequests"),
            503: responseRef("KeysUnavailable"),
        },
    };
}

const listNotFound = "No items found (for the filters) or the page does not exist.";

function listOperation({ tag, operationId, what, schema, parameters, description }) {
    return dataOperation({
        tag, operationId, summary: `List ${what}`, description, parameters,
        ok: { description: `A page of ${what}.`, schema },
        notFound: listNotFound,
    });
}

function detailOperation({ tag, operationId, what, schema, parameters, description }) {
    return dataOperation({
        tag, operationId, summary: `Get ${what}`, description, parameters,
        ok: { description: `The ${what}.`, schema },
        notFound: `The ${what} does not exist.`,
    });
}

// /auth and /account answer 503 when login is not available (needs PostgreSQL and the GitHub settings)
const loginUnavailable = errorResponse("Login (or API keys) is not available in this deployment.");

const redirect = (description, extraHeaders = {}) => ({
    description,
    headers: { ...rateLimitHeaders, Location: { description: "Where the browser goes next.", schema: { type: "string" } }, ...extraHeaders },
});

function buildPaths() {
    const chapterBodyText = { CoverCharacters: "Repeat the field once per character (`CoverCharacters=Luffy&CoverCharacters=Zoro`). Do not send a JSON array." };

    return {
        "/": {
            get: {
                tags: ["Docs"],
                operationId: "getIndex",
                summary: "API index",
                description: "Welcome message with the list of endpoints. A browser (an `Accept` header that prefers `text/html`) is redirected to `/docs` instead; any other client (`*/*`, `application/json`) gets the JSON.",
                responses: { 200: success("The index.", json("ApiIndex")), 302: redirect("Browsers are sent to the interactive docs (`Location: /docs`)."), 429: responseRef("TooManyRequests") },
            },
        },
        "/openapi.json": {
            get: {
                tags: ["Docs"],
                operationId: "getOpenApiDocument",
                summary: "This OpenAPI document",
                description: "The OpenAPI 3.1 document of the API (the one that `/docs` shows). Open CORS and public cache, like `/api/v1`.",
                responses: { 200: success("The document.", { "application/json": { schema: { type: "object" } } }), 429: responseRef("TooManyRequests") },
            },
        },
        "/docs": {
            get: {
                tags: ["Docs"],
                operationId: "getDocsPage",
                summary: "Interactive documentation",
                description: "This page (Swagger UI). \"Try it out\" only runs GET operations.",
                responses: { 200: success("The HTML page.", html), 429: responseRef("TooManyRequests") },
            },
        },
        "/health": {
            get: {
                tags: ["Health"],
                operationId: "getHealth",
                summary: "Health of the API",
                description: "Checks that the database answers (the result is kept for a few seconds). `rateLimit` tells where the rate limit counters live: `redis` while Redis is connected and answering, `memory` otherwise.",
                responses: {
                    200: success("The API and the database answer.", json("Health")),
                    429: responseRef("TooManyRequests"),
                    503: { description: "The database did not answer (the error itself is only in the server log).", headers: rateLimitHeaders, content: json("HealthError") },
                },
            },
        },

        "/api/v1/chapters": {
            get: listOperation({
                tag: "Chapters", operationId: "listChapters", what: "chapters", schema: "ChapterList",
                description: "All the chapters, in order. With `volume` or `arc` only the chapters of that volume or arc.",
                parameters: queryParameters(listQuerySchema, {
                    volume: "Only the chapters of this volume (they all come in one page: `page` and `perPage` are ignored). Name as `Volume_1`.",
                    arc: "Id of an arc: only its chapters. An unknown id answers 404.",
                }),
            }),
            post: {
                tags: ["Chapters"],
                operationId: "createChapter",
                summary: "Create a chapter",
                description: "Admin API key required (checked before the body is read). Not available from \"Try it out\".",
                security: [{ ApiKeyAuth: [] }],
                requestBody: joiToRequestBody(chapterBodySchema, "multipart/form-data", {
                    descriptions: chapterBodyText,
                    files: { Cover: { description: "Cover image (jpg, png or webp). Optional: without it the chapter gets the cover its volume already has.", contentType: "image/jpeg, image/png, image/webp" } },
                }),
                responses: {
                    201: success("The new chapter.", json("Chapter")),
                    400: responseRef("BadRequest"),
                    401: responseRef("InvalidApiKey"),
                    403: errorResponse("The key does not belong to an admin."),
                    409: errorResponse("That chapter number already exists."),
                    413: errorResponse("The image is bigger than the allowed size."),
                    429: responseRef("TooManyRequests"),
                    503: errorResponse("API keys are not available, or Cloudinary is not configured to store the cover."),
                },
            },
        },
        "/api/v1/chapters/{id}": {
            get: detailOperation({
                tag: "Chapters", operationId: "getChapter", what: "chapter", schema: "Chapter",
                parameters: [{ name: "id", in: "path", required: true, description: idText.chapter, schema: { type: "string" } }],
            }),
        },

        "/api/v1/volumes": {
            get: listOperation({ tag: "Volumes", operationId: "listVolumes", what: "volumes", schema: "VolumeList", description: "All the volumes, by number.", parameters: queryParameters(volumeListQuerySchema) }),
        },
        "/api/v1/volumes/{number}": {
            get: detailOperation({
                tag: "Volumes", operationId: "getVolume", what: "volume", schema: "Volume",
                parameters: pathParameters(volumeParamsSchema, { number: "Number of the volume." }),
            }),
        },

        "/api/v1/arcs": {
            get: listOperation({
                tag: "Arcs", operationId: "listArcs", what: "arcs", schema: "ArcList", description: "The story arcs, in story order.",
                parameters: queryParameters(arcListQuerySchema, { saga: "Name of a saga (case-insensitive): only its arcs." }),
            }),
        },
        "/api/v1/arcs/{id}": {
            get: detailOperation({ tag: "Arcs", operationId: "getArc", what: "arc", schema: "Arc", parameters: pathParameters(arcParamsSchema, { id: idText.arc }) }),
        },
        "/api/v1/arcs/{id}/chapters": {
            get: listOperation({
                tag: "Arcs", operationId: "listArcChapters", what: "chapters of the arc", schema: "ChapterList",
                description: "Same listing as `GET /api/v1/chapters?arc=`.",
                parameters: [...pathParameters(arcParamsSchema, { id: idText.arc }), ...queryParameters(arcChaptersQuerySchema)],
            }),
        },
        "/api/v1/arcs/{id}/characters": {
            get: listOperation({
                tag: "Arcs", operationId: "listArcCharacters", what: "characters that debut in the arc", schema: "CharacterList",
                description: "Same listing as `GET /api/v1/characters?arc=`.",
                parameters: [...pathParameters(arcParamsSchema, { id: idText.arc }), ...queryParameters(arcCharactersQuerySchema, { sort: sortCharacters })],
            }),
        },

        "/api/v1/characters": {
            get: listOperation({
                tag: "Characters", operationId: "listCharacters", what: "characters", schema: "CharacterList",
                description: "Manga characters that have a bounty on the wiki or a Devil Fruit. All the filters can be combined.",
                parameters: queryParameters(characterListQuerySchema, characterListText),
            }),
        },
        "/api/v1/characters/{id}": {
            get: detailOperation({ tag: "Characters", operationId: "getCharacter", what: "character", schema: "Character", parameters: pathParameters(characterParamsSchema, { id: idText.character }) }),
        },

        "/api/v1/devil-fruits": {
            get: listOperation({
                tag: "Devil Fruits", operationId: "listDevilFruits", what: "Devil Fruits", schema: "DevilFruitList", description: "The Devil Fruits of the manga.",
                parameters: queryParameters(devilFruitListQuerySchema, {
                    type: "Type of the fruit.",
                    subType: "Sub-type, case-insensitive (for example `Mythical`).",
                    name: "Case-insensitive part of the name, English name, Japanese name or meaning.",
                    hasUser: "`true`: only fruits with a current user. `false`: only those without one.",
                    sort: "`name` (A to Z) or `debut` (by the chapter of the first appearance).",
                }),
            }),
        },
        "/api/v1/devil-fruits/{id}": {
            get: detailOperation({ tag: "Devil Fruits", operationId: "getDevilFruit", what: "Devil Fruit", schema: "DevilFruit", parameters: pathParameters(devilFruitParamsSchema, { id: idText.devilFruit }) }),
        },

        "/api/v1/organizations": {
            get: listOperation({
                tag: "Organizations", operationId: "listOrganizations", what: "crews and organizations", schema: "OrganizationList", description: "Crews and organizations of the manga.",
                parameters: queryParameters(organizationListQuerySchema, {
                    kind: "`crew` or `organization`.",
                    name: "Case-insensitive part of the name, English name or Japanese name.",
                    status: "Status, case-insensitive (for example `Active` or `Disbanded`).",
                    sort: "`name` (A to Z), `debut` (by the chapter of the first appearance) or `members` (most current members first).",
                }),
            }),
        },
        "/api/v1/organizations/{id}": {
            get: detailOperation({ tag: "Organizations", operationId: "getOrganization", what: "crew or organization", schema: "Organization", parameters: pathParameters(organizationParamsSchema, { id: idText.organization }) }),
        },
        "/api/v1/organizations/{id}/members": {
            get: listOperation({
                tag: "Organizations", operationId: "listOrganizationMembers", what: "members of the crew or organization", schema: "CharacterList",
                description: "Current and former members. Same listing as `GET /api/v1/characters?organization=`.",
                parameters: [
                    ...pathParameters(organizationParamsSchema, { id: idText.organization }),
                    ...queryParameters(organizationMembersQuerySchema, { sort: sortCharacters, current: "`true`: only the current members. `false`: only the former ones." }),
                ],
            }),
        },

        "/api/v1/search": {
            get: dataOperation({
                tag: "Search", operationId: "search", summary: "Search everything",
                description: "Searches characters, Devil Fruits, organizations, arcs, chapters and volumes at once (accents and case are ignored). If nothing matches, it tries again tolerating typos and `fuzzy` is `true`.",
                parameters: queryParameters(searchQuerySchema, {
                    q: "Text to look for (at least 2 letters or numbers).",
                    types: `Comma separated list of the types to search (${SEARCH_TYPES.join(", ")}). Default: all of them.`,
                    limit: "Matches returned per type (`total` has the full count).",
                }),
                ok: { description: "The matches of each type.", schema: "SearchResponse" },
            }),
        },

        "/auth/github": {
            get: {
                tags: ["Auth"],
                operationId: "loginWithGithub",
                summary: "Start the login with GitHub",
                description: `${BROWSER_USE} Redirects to GitHub (OAuth with PKCE, no scopes) and sets a short-lived cookie for the flow.`,
                responses: { 302: redirect("Redirect to GitHub."), 429: responseRef("TooManyRequests"), 503: loginUnavailable },
            },
        },
        "/auth/github/callback": {
            get: {
                tags: ["Auth"],
                operationId: "githubCallback",
                summary: "Finish the login with GitHub",
                description: `${BROWSER_USE} GitHub sends the person back here. The answer is always a redirect: to \`/account\` with a session cookie on success, or to \`/account?error=login\` for any failure (with no hint of the reason).`,
                parameters: joiToParameters(callbackQuerySchema, "query", {
                    descriptions: { code: "Authorization code from GitHub.", state: "Value of the `state` sent to GitHub.", error: "Sent by GitHub when the person denies access." },
                }),
                responses: { 302: redirect("Redirect to `/account` (login done) or to `/account?error=login`."), 429: responseRef("TooManyRequests"), 503: loginUnavailable },
            },
        },
        "/auth/me": {
            get: {
                tags: ["Auth"],
                operationId: "getMe",
                summary: "Who is logged in",
                description: BROWSER_USE,
                security: [{ SessionCookie: [] }],
                responses: { 200: success("The logged-in person.", json("User")), 401: responseRef("NotLoggedIn"), 429: responseRef("TooManyRequests"), 503: loginUnavailable },
            },
        },
        "/auth/logout": {
            post: {
                tags: ["Auth"],
                operationId: "logout",
                summary: "Log out",
                description: `${BROWSER_USE} Removes the session and its cookie. Needs an \`Origin\` (or \`Referer\`) equal to the app's own origin.`,
                security: [{}, { SessionCookie: [] }],
                responses: { 204: noContent("Logged out."), 403: responseRef("CrossSite"), 429: responseRef("TooManyRequests"), 503: loginUnavailable },
            },
        },

        "/account": {
            get: {
                tags: ["Account"],
                operationId: "getAccountPage",
                summary: "Account page",
                description: "The static page where a person logs in and manages their API keys. Like the rest of `/account`, it answers 503 when login is not available in this deployment.",
                responses: { 200: success("The HTML page.", html), 429: responseRef("TooManyRequests"), 503: loginUnavailable },
            },
            delete: {
                tags: ["Account"],
                operationId: "deleteAccount",
                summary: "Delete the account",
                description: `${BROWSER_USE} Deletes the person, their sessions and their API keys. Needs an \`Origin\` (or \`Referer\`) equal to the app's own origin.`,
                security: [{ SessionCookie: [] }],
                responses: { 204: noContent("Account deleted."), 401: responseRef("NotLoggedIn"), 403: responseRef("CrossSite"), 429: responseRef("TooManyRequests"), 503: loginUnavailable },
            },
        },
        "/account/keys": {
            get: {
                tags: ["Account"],
                operationId: "listApiKeys",
                summary: "List my API keys",
                description: BROWSER_USE,
                security: [{ SessionCookie: [] }],
                responses: { 200: success("The active keys (never the full key).", json("ApiKeyList")), 401: responseRef("NotLoggedIn"), 429: responseRef("TooManyRequests"), 503: loginUnavailable },
            },
            post: {
                tags: ["Account"],
                operationId: "createApiKey",
                summary: "Create an API key",
                description: `${BROWSER_USE} The full key is in this response and nowhere else: it cannot be shown again. At most 5 active keys per person. Needs an \`Origin\` (or \`Referer\`) equal to the app's own origin.`,
                security: [{ SessionCookie: [] }],
                requestBody: joiToRequestBody(keyBodySchema, "application/json", { descriptions: { name: "A name to recognise the key." } }),
                responses: {
                    201: success("The new key.", json("ApiKeyCreated")),
                    400: responseRef("BadRequest"),
                    401: responseRef("NotLoggedIn"),
                    403: responseRef("CrossSite"),
                    409: errorResponse("The person already has the maximum of active keys."),
                    429: responseRef("TooManyRequests"),
                    503: loginUnavailable,
                },
            },
        },
        "/account/keys/{id}": {
            delete: {
                tags: ["Account"],
                operationId: "revokeApiKey",
                summary: "Revoke an API key",
                description: `${BROWSER_USE} Needs an \`Origin\` (or \`Referer\`) equal to the app's own origin.`,
                security: [{ SessionCookie: [] }],
                parameters: pathParameters(keyParamsSchema, { id: "Id of the key (not the key itself)." }),
                responses: {
                    204: noContent("Key revoked."),
                    400: responseRef("BadRequest"),
                    401: responseRef("NotLoggedIn"),
                    403: responseRef("CrossSite"),
                    404: errorResponse("That key does not exist, is already revoked or belongs to someone else."),
                    429: responseRef("TooManyRequests"),
                    503: loginUnavailable,
                },
            },
        },
    };
}

const rateLimitHeader = (description) => ({ description, schema: { type: "integer" } });

function buildComponents() {
    return {
        securitySchemes: {
            ApiKeyAuth: {
                type: "apiKey",
                in: "header",
                name: "x-api-key",
                description: "API key (`op_live_...`), created in the account page. Optional on the GET operations (a key raises the rate limit); required, with an admin account, to create chapters. Only the header is accepted, never the URL.",
            },
            SessionCookie: {
                type: "apiKey",
                in: "cookie",
                name: "op_session",
                description: "Session cookie set by the login with GitHub. Browser use only: it cannot be sent from this page.",
            },
        },
        headers: {
            RateLimitLimit: rateLimitHeader("Requests allowed in the window for who is asking (their key, or their IP)."),
            RateLimitRemaining: rateLimitHeader("Requests left in the window."),
            RateLimitReset: rateLimitHeader("Seconds until the window ends."),
            RetryAfter: rateLimitHeader("Seconds to wait before trying again."),
        },
        responses: {
            BadRequest: errorResponse("Invalid request: `error` is the first problem and `errors` lists all of them. Also when the API key is sent in the URL instead of the `x-api-key` header."),
            InvalidApiKey: errorResponse("The `x-api-key` header is not a valid, active key (or an admin key is needed and none was sent). One message for every case."),
            NotLoggedIn: errorResponse("No valid session."),
            CrossSite: errorResponse("The `Origin` (or `Referer`) is not the app's own origin."),
            KeysUnavailable: errorResponse("A key was sent but API keys are not available in this deployment (they need PostgreSQL)."),
            TooManyRequests: {
                description: "Rate limit reached. Wait `Retry-After` seconds.",
                headers: { ...rateLimitHeaders, "Retry-After": headerRef("RetryAfter") },
                content: json("Error"),
            },
        },
        schemas: componentSchemas,
    };
}

const DESCRIPTION = [
    "REST API of the One Piece manga: chapters, volumes, story arcs, characters, Devil Fruits, crews and organizations.",
    "",
    "The text data comes from the [One Piece Wiki](https://onepiece.fandom.com) (Fandom), obtained through its official MediaWiki API; its content is available under the [CC BY-SA](https://creativecommons.org/licenses/by-sa/3.0/) license. The images are also obtained from the wiki and are the property of Eiichiro Oda / Shueisha. This project is not affiliated with, endorsed by or sponsored by the One Piece Wiki, Fandom, Eiichiro Oda or Shueisha.",
    "",
    "**Rate limit.** Every answer carries `RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset`; past the limit the answer is `429` with `Retry-After`. Anonymous requests share a limit per IP; an API key (header `x-api-key`) has its own, higher one.",
    "",
    "**Try it out** is enabled only for GET operations. The operations that write (`POST`, `DELETE`) are documented but cannot be sent from this page. `/auth` and `/account` are for the browser (session cookie).",
].join("\n");

const TAGS = [
    { name: "Chapters", description: "Manga chapters." },
    { name: "Volumes", description: "Volumes (tankobon)." },
    { name: "Arcs", description: "Story arcs and sagas." },
    { name: "Characters", description: "Characters with a bounty or a Devil Fruit." },
    { name: "Devil Fruits", description: "Devil Fruits and their users." },
    { name: "Organizations", description: "Crews and organizations, and their members." },
    { name: "Search", description: "Global search over every entity." },
    { name: "Health", description: "Is the API up?" },
    { name: "Auth", description: `Login with GitHub. ${BROWSER_USE}` },
    { name: "Account", description: `The logged-in person's account and API keys. ${BROWSER_USE}` },
    { name: "Docs", description: "The index, this document and the interactive documentation." },
];

// `version` is the API version (info.version); `serverUrl` is relative (`/`) unless the document is served for a fixed host
export function buildOpenApiDocument({ version = "v1", serverUrl = "/" } = {}) {
    return {
        openapi: "3.1.0",
        info: { title: "One Piece manga API", version, description: DESCRIPTION, license: { name: "MIT", url: "https://opensource.org/licenses/MIT" } },
        servers: [{ url: serverUrl }],
        tags: TAGS,
        paths: buildPaths(),
        components: buildComponents(),
    };
}
