
# API - One Piece - manga

A One piece API that provides you all the current chapter and volumes to 109 with the amount of pages,title,cover,volume title and other.

**Documentation:** interactive at [`/docs`](/docs) (Swagger UI) and the OpenAPI 3.1 document at [`/openapi.json`](/openapi.json). "Try it out" only runs `GET` operations.




## Appendix

The information is extracted from <a href="https://onepiece.fandom.com/wiki/Chapters_and_Volumes/Volumes">One Piece wiki</a> by scrapping it with puppeteer and it is stored in a json file (`data/data.json`). The API is built with express.js and node.js, and the volume covers are hosted on [Cloudinary](https://cloudinary.com/), so the repository stays light.

## Project structure

```
src/
  server.js          entry point: wires the dependencies and starts the server
  app.js             builds the Express app (no listen, easy to test)
  config/            environment variables and Cloudinary setup
  routes/            URL -> controller
  docs/              OpenAPI document (openapi.js), response schemas (schemas.js) and the Joi -> OpenAPI converter (joiToOpenApi.js)
  controllers/       read the request / write the response
  services/          business logic (chapters, volumes, arcs, characters, devil fruits, organizations, search, image upload)
  repositories/      data access: JSON store repositories, and repositories/postgres/ (PostgreSQL via Kysely)
  db/                PostgreSQL: connection, migrations/, migrate.js, seed.js, rows.js (row <-> object mapping)
  middlewares/       security headers and CORS, HTTP cache, rate limit, auth (session, API keys), upload, validation (Joi), error handling
  rateLimit/         rate limit stores: memory, Redis (sliding window, Lua script) and the fallback between them
  schemas/           Joi schemas (query and body validation)
  utils/             pagination, errors, atomic file writes, text search (search.js)
  scripts/           scraping and one-off scripts (not used by the server)
data/data.json       chapters, volumes, arcs, characters, devil fruits and organizations (also the seed for PostgreSQL)
docker/postgres/     init.sql: creates the limited user onepiece_app (dev only)
docker-compose.yml   local PostgreSQL 17 and Redis 7
public/              static pages: /account and /docs (no build step, no inline scripts)
test/                node:test tests
```

## Run Locally

Clone the project

```bash
  git clone https://github.com/zyperr/one-piece-manga-api.git
```

Go to the project directory

```bash
  cd one-piece-manga-api
```

Install dependencies (this project uses [pnpm](https://pnpm.io/installation), Node >= 20.12)

```bash
  pnpm install
```
puppeteer is only needed for the scraping scripts. If you want to run them, allow its install script (it downloads Chromium) with `pnpm approve-builds`.

Create your environment file and fill it in (see `.env.example`)

```bash
  cp .env.example .env
```

| Variable | Required | Description |
| :------- | :------- | :---------- |
| `API_KEY_PEPPER` | with PostgreSQL | Secret (at least 32 characters) used to hash the API keys. The server does not start with `DATABASE_URL` and without it. **Changing it invalidates every existing API key.** Generate one with `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"` and never commit it. |
| `CLOUDINARY_URL` | for uploads | `cloudinary://<key>:<secret>@<cloud>` from your Cloudinary dashboard. Or use `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` and `CLOUDINARY_API_SECRET`. |
| `CLOUDINARY_FOLDER` | no | Folder for the covers. Default `one-piece-manga-api/volumes`. |
| `CLOUDINARY_ORGANIZATIONS_FOLDER` | no | Folder for the images of the crews and organizations (`pnpm images:organizations`). Default `one-piece-manga-api/organizations`. |
| `PORT` | no | Default `8080`. |
| `UPLOAD_MAX_BYTES` | no | Max size of an uploaded image. Default 5 MB. |
| `COVER_WIDTH` | no | Width in px of the covers the API delivers. Default `600`. |
| `CACHE_MAX_AGE` | no | Seconds that clients may cache the `GET` answers of `/api/v1`. Default `300`. |
| `DATABASE_URL` | no | PostgreSQL connection of the app (user without DDL permissions). Without it the server uses `data/data.json`. |
| `DATABASE_MIGRATION_URL` | no | User with DDL permissions, used only by `pnpm db:migrate` and `pnpm db:seed`. Falls back to `DATABASE_URL`. |
| `TEST_DATABASE_URL` | no | Throwaway database for the PostgreSQL integration tests. Without it they are skipped. |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | for login | Credentials of your GitHub OAuth App (see [Login with GitHub](#login-with-github)). Never commit them. |
| `GITHUB_CALLBACK_URL` | for login | Must be the callback URL of the OAuth App, e.g. `http://localhost:8080/auth/github/callback`. |
| `APP_ORIGIN` | for login | Public origin of the app without trailing slash, e.g. `http://localhost:8080`. With `https://` the cookies are `Secure`. |
| `ADMIN_GITHUB_IDS` | no | Numeric GitHub ids, comma separated, that get the `admin` role when they log in. Other values are ignored with a warning. |
| `SESSION_TTL_DAYS` | no | Days a login session lasts. Default `7`. |
| `RATE_LIMIT_WINDOW_SECONDS` | no | Seconds of the rate limit window. Default `60`. |
| `RATE_LIMIT_ANONYMOUS` | no | Requests per window without an API key, per IP. Default `30`. |
| `RATE_LIMIT_API_KEY` | no | Requests per window with an API key, per key. Default `120`. |
| `RATE_LIMIT_IP` | no | Requests per window from one IP to any route (in-memory shield). Default `300`. |
| `RATE_LIMIT_AUTH` | no | Requests per window to the login flow (`/auth/github` and its callback, per IP) and to account changes (keys and `DELETE /account`, per user). Default `10`. |
| `REDIS_URL` | no | Redis for the per-key and per-IP counters (`redis://localhost:6379` locally, `rediss://` with TLS in production). It may contain a password: never commit it. Without it the counters are kept in memory. |
| `TRUST_PROXY` | no | Number of proxies in front of the server (integer >= 1). Leave it unset without a proxy. See [Rate limits](#rate-limits). |
| `NODE_ENV` | no | Set to `production` in production: the server then refuses to start without `DATABASE_URL`, or with login enabled and an `APP_ORIGIN` that is not `https://`, and warns about a missing `REDIS_URL` or `TRUST_PROXY`. |
| `DEBUG_IP` | no | Exactly `1` mounts the temporary `GET /debug/ip` (admin API key) used to measure `TRUST_PROXY` behind a proxy. Leave it unset otherwise. See [docs/DEPLOY.md](docs/DEPLOY.md). |
| `PUPPETEER_SKIP_DOWNLOAD` | no | `true` when installing where no scraper will run (CI, Render): skips the Chromium download. |
| `TEST_REDIS_URL` | no | Throwaway Redis for the Redis integration tests. Without it they are skipped. |

Rate limit values that are not positive integers fall back to the default (with a warning).

In production both URLs must end with `?sslmode=verify-full` (TLS with certificate check; `require` works too but the installed `pg` prints a security warning for it) and `DATABASE_URL` must belong to a user that only has `SELECT`, `INSERT`, `UPDATE` and `DELETE`.

Start the server

```bash
  pnpm dev
```
and run the tests with `pnpm test`.

### PostgreSQL (optional)

Without `DATABASE_URL` the server reads and writes `data/data.json` and prints `DATABASE_URL is not set: using data/data.json`; `pnpm test` needs no database. With `DATABASE_URL` it uses PostgreSQL (the API answers the same).

```bash
  docker compose up -d      # PostgreSQL 17 on 127.0.0.1:5432 (owner onepiece, limited user onepiece_app)
  pnpm scrap:characters     # 1. characters into data/data.json
  pnpm scrap:fruits         # 2. devil fruits into data/data.json
  pnpm scrap:organizations  # 3. crews and organizations into data/data.json
  pnpm images:organizations # 4. images of the groups to Cloudinary (see Organizations)
  pnpm db:migrate           # 5. creates the tables (pnpm db:migrate --down reverts the last migration)
  pnpm db:seed              # 6. loads data/data.json into PostgreSQL (idempotent, never deletes)
  pnpm dev                  # 7. server (with DATABASE_URL set in .env)
```
Local values for `.env` (dev-only passwords, from `docker/postgres/init.sql`):

```
DATABASE_URL=postgres://onepiece_app:onepiece_app@localhost:5432/onepiece
DATABASE_MIGRATION_URL=postgres://onepiece:onepiece@localhost:5432/onepiece
```
`data/data.json` stays the seed: the scrapers write there, not into the database. `pnpm db:seed` runs in one transaction, updates existing rows and never deletes chapters, volumes, arcs or characters (those created with POST survive). The members of each organization are replaced by the ones in the file.

Integration tests (compare the PostgreSQL repositories with the JSON ones, duplicate chapter `409` and an SQL injection check). They truncate the tables, so use a throwaway database:

```bash
  TEST_DATABASE_URL=postgres://onepiece:onepiece@localhost:5432/onepiece pnpm test
```

### Redis (optional)

`docker compose up -d` also starts Redis 7 on `127.0.0.1:6379` (no persistence: the counters do not need to survive a restart). Postgres and Redis are published only on `127.0.0.1`: otherwise anyone on your network could connect to them (Redis has no password). To use it, set `REDIS_URL=redis://localhost:6379` in `.env`. Without `REDIS_URL` the server starts and limits requests in memory (it prints a warning). Integration tests of the Redis store (they only use keys with their own prefix and delete them at the end):

```bash
  TEST_REDIS_URL=redis://localhost:6379 pnpm test
```

### Moving the covers to Cloudinary (one time)

The covers used to live in `public/imgs`. To upload them to Cloudinary and update `data/data.json`:

```bash
  pnpm migrate:images --dry-run   # shows what it would do
  pnpm migrate:images             # uploads and rewrites the Cover urls
```
It can be run again safely (existing images are not overwritten). After that you can delete `public/imgs` from the repository.


### Covers that are still missing

```bash
  pnpm covers:missing --dry-run   # shows which volumes have no Cloudinary cover and where the wiki has the image
  pnpm covers:missing             # uploads them to Cloudinary and updates data/data.json
```
It looks the images up through the wiki's official API (`File:Volume N.png`). Existing Cloudinary images are never overwritten, so it can be run again safely. Use `--volumes 19,44` to limit it to some volumes. To replace a wrong image that is already on Cloudinary use `pnpm covers:missing --volumes 110 --replace` (add `--dry-run` first).

### Updating the data from the wiki

```bash
  pnpm scrap
```
Downloads the volumes page through the official [MediaWiki API](https://onepiece.fandom.com/api.php) of the wiki (no browser window, nothing to verify) and updates `data/data.json`. It reads the HTML in a headless Chromium that never visits the wiki, so puppeteer must be allowed to install it (`pnpm approve-builds`). Ids, covers and summaries that are already stored are kept.

If Cloudflare also blocks the download, open the url that the error shows in your normal browser, save the JSON and run `pnpm scrap --file <saved file>`.

### Summaries of new chapters

```bash
  pnpm scrap:chapters                          # only chapters that have no summary yet
  pnpm scrap:chapters --from 1111 --to 1190    # a range
  pnpm scrap:chapters --all                    # every chapter (~1200 requests, slow)
  pnpm scrap:chapters --dry-run                # just lists the chapters it would fetch
```
Fills `ShortSummary`, `CoverPageInfo` and `coverChapter` from each chapter page, one request per chapter through the wiki API (with a short pause). It saves progress every 20 chapters, never erases a stored value with an empty one, and lists the chapters that had no cover image or failed (run it again to retry them).

### Story arcs

```bash
  pnpm scrap:arcs             # downloads the "Story Arcs" page and saves the arcs
  pnpm scrap:arcs --dry-run   # shows what it found without saving
```
Reads the arcs (saga, chapters, volumes, episodes, summary and key plot points) from the wiki's official API and stores them in `data/data.json` (`Arcs`). It warns if two arcs leave a hole or overlap in the chapters, and it never saves an empty result. An arc that is still running has `ChapterEnd: null`, so nothing has to be edited when new chapters are added.

### Characters

```bash
  pnpm scrap:characters             # downloads character infoboxes and saves
  pnpm scrap:characters --dry-run   # shows summary without saving
```
Fetches every page using `Template:Char Box` from the wiki's official MediaWiki API (`pageprops.infoboxes`, no browser needed) and stores them in `data/data.json` (`Characters`). Only characters that have a `bounty` field (including `Unknown`, saved with `Bounty: null`) or a Devil Fruit (`dfname`), and a manga debut (`Chapter <n>`), are included; movie/game-only characters and characters with neither a bounty nor a Devil Fruit are skipped. It never saves an empty result.

### Devil Fruits

```bash
  pnpm scrap:fruits             # downloads devil fruit infoboxes and saves
  pnpm scrap:fruits --dry-run   # shows summary (Mera Mera no Mi and Gura Gura no Mi) without saving
```
Run `pnpm scrap:characters` first (it fails otherwise). Fetches every page using `Template:Devil Fruit Box` and stores the manga fruits in `data/data.json` (`DevilFruits`): `id`, `Name`, `JapaneseName`, `EnglishName`, `Meaning`, `Type` (`Paramecia`, `Zoan`, `Logia` or `Unknown`), `SubType` (e.g. `Ancient`, `Mythical`, `Special`, or `null`), `DebutChapter`, `DebutEpisode`, `FruitDebutChapter` and `Users`. Each user is `{ Name, CharacterId, Current, Note }`: `Current` is `true` for the present user and `false` for previous ones (a fruit can pass from one user to another), and `CharacterId` is `null` when the user is not in our characters (the name is kept anyway). Fruits without a manga debut are skipped. It never saves an empty result.

#### Devil Fruit images

```bash
  pnpm images:fruits --dry-run    # how many images and how many MB; uploads nothing
  pnpm images:fruits              # uploads the fruits that have no Image yet
  pnpm images:fruits --replace    # uploads again even if the fruit already has an Image
  pnpm images:fruits --wiki-urls  # uploads nothing: saves the URLs of the wiki images
```
`pnpm scrap:fruits` also keeps the file name of the infobox image of each fruit (`ImageFile`) and of the transformation forms of its user (`FormFiles`). `pnpm images:fruits` looks those files up through the wiki's official API (batches of 50, with a pause), uploads each one to Cloudinary (folder `CLOUDINARY_FRUITS_FOLDER`, default `one-piece-manga-api/devil-fruits`; `public_id` = id of the fruit, and `<id>-<form>` for the forms, at most 3 uploads at once) and saves `Image` and `Forms: [{ Name, Image }]` in `data/data.json`, writing progress every 20 fruits. Run the dry run first: it prints the total size before anything is uploaded.

`pnpm scrap:fruits` keeps the `Image` and `Forms` already uploaded when the wiki file did not change (same fruit `id` and same `ImageFile`/form file); it reports how many it kept and how many are pending for `pnpm images:fruits`. Run `pnpm images:fruits` again only for the pending ones.

Order: `pnpm scrap:fruits` -> `pnpm images:fruits` -> `pnpm db:migrate` -> `pnpm db:seed`.

### Organizations

```bash
  pnpm scrap:organizations             # downloads crew and organization infoboxes and saves
  pnpm scrap:organizations --dry-run   # shows totals and the Straw Hat Pirates, Marines and Seven Warlords of the Sea without saving
```
Run `pnpm scrap:characters` first (it fails otherwise). Fetches the pages that use `Template:Crew Box` (`crew`), `Template:Organization Box` (`organization`) and `Template:Simple Box` (`organization`, only the pages of the categories `Antagonist Groups`, `Former Groups`, `Pirate Groups`, `Marine Groups`, `World Government Groups` and `Underworld Groups`: that template is also used for concepts like Belly), plus the pages of those categories (`list=categorymembers`) and the redirects of the affiliation names (`action=query&redirects=1`), all through the wiki's official API. Only groups with a manga debut (`Chapter <n>`) are kept. The fields are read by their label on the wiki (`Captain`, `Leader(s)`, `Fleet Admiral`, `Affiliation`, `Total Bounty`, `Main Ship`...), because the infobox has generic field names. The members come from the `Affiliations` of each character. It prints the totals per `Kind`, the linked memberships and how many affiliations have no group, and it never saves an empty result.

The infoboxes also give the image of each group. `pnpm scrap:organizations` keeps the file names in `ImageFile` and `OtherImageFiles` (`NoPicAvailable.png`, the wiki's "no picture" placeholder, is discarded: such a group has `ImageFile: null`), and keeps the `Image` and `OtherImages` already uploaded when the wiki file did not change (same group `id` and same file; it reports how many it kept and how many are pending).

```bash
  pnpm images:organizations --dry-run    # how many images and how many MB; uploads nothing
  pnpm images:organizations              # uploads the groups that have no Image yet
  pnpm images:organizations --replace    # uploads again even if the group already has an Image
  pnpm images:organizations --wiki-urls  # uploads nothing: saves the URLs of the wiki images
```

`pnpm images:organizations` looks the files up through the wiki's official API (batches of 50, with a pause), uploads each one to Cloudinary (folder `CLOUDINARY_ORGANIZATIONS_FOLDER`, default `one-piece-manga-api/organizations`; `public_id` = id of the group, and `<id>-<caption>` for the other images, at most 3 uploads at once) and saves `Image` and `OtherImages: [{ Caption, Image }]` in `data/data.json`, writing progress every 20 groups. Run the dry run first: it prints the total size before anything is uploaded.

Order for the groups: `pnpm scrap:characters` -> `pnpm scrap:organizations` -> `pnpm images:organizations` -> `pnpm db:migrate` -> `pnpm db:seed`.

What it stores in `data/data.json`:
- `Chapters`: every chapter, now also with `TextJapanese` and `TextRomaji`.
- `Arcs`: one entry per story arc (see [Arcs](#arcs)).
- `Characters`: manga characters with bounties (see [Characters](#characters)).
- `DevilFruits`: manga devil fruits with their users (see [Devil Fruits](#devil-fruits)).
- `Organizations`: manga crews and organizations with leaders and members (see [Organizations](#organizations)).
- `Volumes`: one entry per volume with `Japan` and `US` editions (`Title`, `ReleaseDate` as `YYYY-MM-DD`, `Pages`, `Isbn`), `CoverCharacters` and the numbers of its `Chapters`.

## API Reference
All data endpoints live under `/api/v1`. `/` (welcome) and `/health` have no version.

### OpenAPI document and `/docs`

`GET /openapi.json` is the OpenAPI 3.1 document of the whole API (open CORS and the same public cache as `/api/v1`), and `GET /docs` shows it with [Swagger UI](https://swagger.io/tools/swagger-ui/). Both are served by the API itself: the Swagger UI files come from `node_modules/swagger-ui-dist` (no CDN) and the page has no inline script, so the `helmet` CSP is the same as everywhere else. "Try it out" is enabled only for `GET`; the endpoints that write (`POST /api/v1/chapters`, `/auth`, `/account`) are documented but cannot be sent from the page. The key typed in "Authorize" is not stored in the browser.

How the document is made (built once when the app starts, in `src/docs/`):
- **Parameters and request bodies are generated from the Joi schemas** of `src/schemas/` with `joi-to-json` (`joiToOpenApi.js`), so a limit changed in Joi changes the documentation. What Joi cannot say (for example `minBounty <= maxBounty`) is written as the description of the parameter in `openapi.js`.
- **Responses are written by hand** as `components.schemas` in `schemas.js`, closed with `additionalProperties: false`.
- **The tests keep it in sync** (`test/openapi.test.js`): the document must be valid OpenAPI 3.1; every route registered in Express must be documented and every documented operation must exist in Express; and the real responses of the test app are validated with `ajv` against `components.schemas`, so a field added to a response without documenting it makes a test fail.

To add an endpoint: add its route, then add the operation to `buildPaths()` in `src/docs/openapi.js` (with its parameters from the Joi schema) and its response schema to `src/docs/schemas.js`. If you forget, `pnpm test` fails.

### little thing you'll need to know.
`Cover` is the url of the volume cover on Cloudinary, **reduced** (600 px wide, automatic quality and format: a few KB instead of several MB), so you can use it directly in an `<img>`. `CoverOriginal` is the full size image. Chapters and volumes without a Cloudinary image have neither of the two.
#### Get all items

```http
  GET /api/v1/chapters
```
### query Parameters
| Parameter | Type     | Description                | optional |min |max |default |pattern |
| :-------- | :------- | :------------------------- |:-------- |:-------- |:-------- |:-------- |:-------- |
| `page` | `integer` | select a page | `true` | `1` |`111` |`1` |`-` |
| `perPage` | `integer` | select the amount of elements per page| `true` |`1` |`10` |`10` |`-` |
| `volume` | `string` | select a specific volume | `true` |`-` |`-` |`-` |`v/Volume_{number}` |
| `arc` | `string` | only the chapters of an arc (not together with `volume`) | `true` |`-` |`-` |`-` |`e.g. romance-dawn` |


#### Get volume

```http
  GET /api/v1/chapters/:id
```
### path Parameters
| Parameter | Type     | Description                       | optional |
| :-------- | :------- | :-------------------------------- | :------- |
| `id`      | `string` | **Required**. Id of item to fetch | `false` |

### Post chapter

Requires the `x-api-key` header with the API key of an **admin** (see [API keys](#api-keys-and-the-account-page)). Without a key the API answers `401`, with a key of a normal user `403`, with an invalid or revoked key `401`. It needs PostgreSQL: without it keys are not available (`503` when a key is sent).

 **Endpoint**: /api/v1/chapters
 </br>
 **Content-Type**: multipart/form-data

#### Body
| Field | Type | Required | Notes |
| :---- | :--- | :------- | :---- |
| `Text` | string | yes | Title of the chapter |
| `Chapter` | integer >= 1 | yes | Must not exist yet (`409` otherwise) |
| `Volume` | integer >= 1 | yes | |
| `CoverCharacters` | array of strings | yes | Repeat the field: `-F CoverCharacters=Luffy -F CoverCharacters=Zoro` |
| `TotalPagesPerVolume` | integer >= 1 | yes | |
| `VolumeTitle` | string | yes | |
| `Cover` | file (jpg, png, webp, max 5 MB) | no | Uploaded to Cloudinary. If missing, the cover of the volume is reused when it exists |
| `ShortSummary`, `CoverPageInfo`, `coverChapter` | string | no | |

`id` is generated automatically and unknown fields are ignored. The answer has the same `Cover` / `CoverOriginal` pair as the GET endpoints.

#### Request example
```bash
curl -X POST http://localhost:8080/api/v1/chapters \
  -H "x-api-key: $ADMIN_API_KEY" \
  -F "Text=Romance Dawn - The Dawn of the Adventure" \
  -F "Chapter=1" -F "Volume=1" -F "TotalPagesPerVolume=216" -F "VolumeTitle=Romance Dawn" \
  -F "CoverCharacters=Monkey D. Luffy" -F "CoverCharacters=Roronoa Zoro" \
  -F "Cover=@Volume 1.png"
```

```http
    HTTP/1.1 201 Created
````

```json
    {
        "Text": "Romance Dawn - The Dawn of the Adventure",
        "Chapter": 1,
        "Volume": 1,
        "CoverCharacters": [
            "Monkey D. Luffy",
            "Roronoa Zoro"
        ],
        "TotalPagesPerVolume": 216,
        "VolumeTitle": "Romance Dawn",
        "id": "3b9017d4-215a-4903-81fd-7900cb9ebbce",
        "Cover": "https://res.cloudinary.com/<cloud>/image/upload/.../volume-1.png"
    }
```

#### Errors
| Status | When |
| :----- | :--- |
| `400` | Invalid data or image type |
| `401` | Missing API key (`API key required`) or invalid API key (`Invalid API key`) |
| `403` | The key does not belong to an admin |
| `409` | The chapter number already exists |
| `413` | Image bigger than the limit |
| `502` | Cloudinary rejected the upload |
| `503` | API keys (PostgreSQL) or Cloudinary not configured |


## Health

```http
  GET /health
```

Tells whether the API and its data source (PostgreSQL or `data/data.json`) answer. Never cached.

```json
{ "status": "ok", "database": "postgres", "rateLimit": "redis", "uptime": 3600, "version": "v1" }
```

`database` is `postgres` or `json`, `rateLimit` is `redis` or `memory` (where the counters of the rate limit live **right now**: `redis` while the Redis client is connected and its last use did not fail, `memory` without `REDIS_URL`, while Redis is not connected or while the 10-second pause after a failure lasts; see [Rate limits](#rate-limits)), `uptime` are the seconds since the server started. The result is **kept for 5 seconds, failures too**: after the database recovers `/health` can keep answering `503` for up to 5 seconds. However many requests arrive, the database is checked at most once every 5 seconds, and requests that arrive during a check share it. If the data source fails or takes more than 2 seconds the answer is `503` with `{ "status": "error", "database": "postgres" }`; the reason is only written to the server log.

## Caching and CORS

- **CORS:** `/api/v1`, `/health` and `/openapi.json` answer with `Access-Control-Allow-Origin: *` for `GET`, `HEAD` and `OPTIONS`, so any website can read the API from the browser. The write endpoint (`POST /api/v1/chapters`) is **not** enabled for other origins. Browsers may send the `x-api-key` header in cross-origin reads (the preflight accepts it).
- **Security headers:** every response carries the [helmet](https://helmetjs.github.io/) headers (`X-Content-Type-Options: nosniff`, etc.) and `Cross-Origin-Resource-Policy: cross-origin`.
- **Cache:** successful `GET`/`HEAD` answers of `/api/v1` send `Cache-Control: public, max-age=<CACHE_MAX_AGE>, stale-while-revalidate=86400` (`CACHE_MAX_AGE` defaults to `300` seconds). Errors, writes and `/health` send `Cache-Control: no-store`.
- **Revalidation:** every answer has an `ETag`; send it back in `If-None-Match` and the API answers `304 Not Modified` without a body.

## Rate limits

Every request is counted in two layers. Past the limit the answer is `429`.

| Layer | Counts | Default | Variable | Store |
| :---- | :----- | :------ | :------- | :---- |
| IP shield | every route (`/`, `/health`, `/api/v1`, `/auth`, ...) per IP, before the API key is checked | 300 per minute | `RATE_LIMIT_IP` | memory (fixed window) |
| Login | `GET /auth/github` and `GET /auth/github/callback`, per IP | 10 per minute | `RATE_LIMIT_AUTH` | Redis (memory if it fails) |
| Account changes | `POST /account/keys`, `DELETE /account/keys/:id` and `DELETE /account`, per user | 10 per minute | `RATE_LIMIT_AUTH` | Redis (memory if it fails) |
| `/api/v1` with `x-api-key` | per key | 120 per minute | `RATE_LIMIT_API_KEY` | Redis (memory if it fails) |
| `/api/v1` without a key | per IP | 30 per minute | `RATE_LIMIT_ANONYMOUS` | Redis (memory if it fails) |

The window is `RATE_LIMIT_WINDOW_SECONDS` (default 60). `/` and `/health` do not use the per-key / per-IP layer, but the shield counts them. CORS preflights (`OPTIONS`) do not count in the per-key / per-IP layer. An invalid key answers `401` and still counts in the shield. `GET /auth/me` and `POST /auth/logout` only have the shield (the `/account` page calls `/auth/me` on every load), and the account counter is per user (`account:<userId>`, checked after the session), so two people behind the same IP do not share it.

**Why two layers.** The shield is in memory, so whoever goes past it gets a `429` without touching Redis or the database. It stops someone from trying keys, rotating keys or accounts to multiply the limit, downloading everything at once, hammering the expensive endpoints and spending the free Redis quota (the limiter uses Redis commands even when it answers `429`). The second layer is the fair limit of each client: the key's name in Redis is its id (never the key or its hash), and without a key it is the IP.

**Sliding window.** Redis keeps two counters per client (current and previous window) and estimates the use as `previous * (time left in the window) / window + current`. Reading, estimating and incrementing happen in one Lua script, so two simultaneous requests cannot both pass the limit; a rejected request does not increment. The counters expire after two windows.

**Headers.** Limited answers carry `RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset` (seconds until the window ends). With the sliding window `Retry-After` is an approximate lower bound: it is the time to the end of the current window, and if the counter is already full the next request can be rejected again (with a new `Retry-After`). The shield's `429` also carries the CORS headers on `/api/v1` and `/health`, so a page from another origin can read it. A `429` also has `Retry-After` (seconds), `Cache-Control: no-store` and the body `{ "error": "Too many requests" }`.

**If Redis fails.** The API does not stop: when Redis errors or takes more than 100 ms, that request is counted by an in-memory fixed window of the process (counters are not shared between processes) and a warning is logged, at most once a minute and without the URL. After a failure Redis is not tried again for 10 seconds (every request is counted in memory meanwhile); then one request tries it again. `GET /health` shows `"rateLimit": "memory"` while that happens. The server also starts if Redis is down and keeps reconnecting (waiting up to 5 seconds between tries).

**Per process.** The shield and the in-memory fallback live in the memory of each process: with several instances every one counts on its own, so the effective limit is multiplied by the number of instances (with a single instance it does not matter). When Redis comes back, the memory and Redis counters are not synchronised. When the memory store is full (50 000 names) it drops the least recently used ones.

**IPv6.** IPv6 clients are counted per `/64` network (the usual size of a home or a server), and IPv4-mapped addresses (`::ffff:1.2.3.4`) count as that IPv4.

**Not covered.** This does not stop a distributed attack (many IPs or many networks): that is solved at the host or with a CDN.

### TRUST_PROXY

The limiter uses the IP that Express sees. Behind a proxy (e.g. Render) that is the proxy's IP unless you set `TRUST_PROXY` to the **exact** number of proxies in front of the server (an integer >= 1; `true` is not accepted). The risk goes both ways: with a number higher than the real one, or with `TRUST_PROXY` set when there is no proxy, anyone can fake their IP with the `X-Forwarded-For` header and skip the rate limit; with it unset behind a proxy, every client shares the proxy's IP and the limit is hit by everyone together. Leave it unset in local development, and in production check your host's documentation and which IP the server sees.

## Deployment

The API runs on Render (free web service) with Neon (PostgreSQL) and Upstash (Redis). `main` is production: every push to `main` runs the tests, applies the migrations from GitHub Actions and then calls Render's deploy hook; every Pull Request runs the same tests in CI. The step-by-step guide (accounts, database roles, secrets, the production OAuth callback, how to measure `TRUST_PROXY` and the final checks) is in [docs/DEPLOY.md](docs/DEPLOY.md).

## Login with GitHub

People can log in with their GitHub account. It needs PostgreSQL (`DATABASE_URL`, with `pnpm db:migrate` applied) and the four settings `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_CALLBACK_URL` and `APP_ORIGIN`. Without any of them `/auth/*` and `DELETE /account` answer `503 {"error":"Authentication is not available"}` and the data endpoints keep working as before.

### Create the OAuth App

1. GitHub, Settings, Developer settings, OAuth Apps, New OAuth App.
2. **Authorization callback URL:** the same value as `GITHUB_CALLBACK_URL` (an OAuth App accepts several, e.g. one for local and one for production).
3. Copy the Client ID and generate a Client secret; put both in `.env` (never in git). **No scopes are requested**: the login asks for no permissions beyond reading your public profile.

### Flow

1. `GET /auth/github` sets a short-lived `op_oauth` cookie (state and PKCE verifier, `HttpOnly`, `SameSite=Lax`, 10 minutes) and redirects to GitHub (authorization code flow with PKCE `S256`).
2. GitHub sends the person back to `GET /auth/github/callback`. The API checks the `state`, exchanges the code for a token, reads the public profile **once** and then **discards the token** (it is revoked on GitHub, best effort, and never stored or logged; the refresh token that GitHub may return is ignored).
3. A session is created and the browser is redirected to `/account`. Every failure (denied access, wrong state, GitHub down) redirects to `/account?error=login` without saying why. There is no `next` parameter: the redirect target is fixed.

### What is stored

- **Stored:** the numeric GitHub id, the `login`, the avatar URL, the role (`user`, or `admin` for the ids in `ADMIN_GITHUB_IDS`) and dates.
- **Sessions:** a random 32-byte identifier lives only in the `op_session` cookie (`HttpOnly`, `SameSite=Lax`, `Secure` with an `https://` `APP_ORIGIN`); the database keeps only its SHA-256 hash and the expiry date.
- **Not stored:** email, GitHub tokens (access or refresh), authorization codes, PKCE verifiers.

### Endpoints

| Method and path | Answer |
| :-------------- | :----- |
| `GET /auth/github` | `302` to GitHub |
| `GET /auth/github/callback` | `302` to `/account` or `/account?error=login` |
| `GET /auth/me` | `200 { id, login, avatarUrl, role }`, or `401` without a valid session |
| `POST /auth/logout` | `204`, deletes the session (also `204` without a session) |
| `DELETE /account` | `204`, deletes the user, their sessions and their API keys; `401` without a session |
| `GET /account` | The account page (HTML, same origin only) |
| `GET /account/keys` | `200 { keys: [{ id, name, prefix, createdAt, lastUsedAt }] }` (active keys, newest first) |
| `POST /account/keys` | Body `{ "name": "..." }` (1 to 50 characters). `201 { id, name, prefix, createdAt, key }`; `409` with 5 active keys |
| `DELETE /account/keys/:id` | `204` revokes the key; `404` if it is not yours, already revoked or unknown |

`POST` and `DELETE` need an `Origin` (or `Referer`) header equal to `APP_ORIGIN`; otherwise `403 Cross-site request rejected`. These routes send `Cache-Control: no-store` and no CORS headers. The rules for this area are in `.agent/rules/05-autenticacion.md`.

## API keys and the account page

Open `/account` in a browser (it needs the login above), sign in with GitHub and create your API keys there.

- **Use a key:** send it in the `x-api-key` header, never in the URL (`?api_key=` or `?apiKey=` answer `400`). Reading `GET /api/v1/*` works with or without a key; a key that is invalid, malformed or revoked always answers `401 Invalid API key` (it is never treated as anonymous). Without PostgreSQL or `API_KEY_PEPPER`, a request with a key answers `503`.
- **Roles:** keys of normal users can only read. Keys of admins can also write (`POST /api/v1/chapters`). The role comes only from `ADMIN_GITHUB_IDS` and is synchronized when the server starts: whoever is removed from the list loses the admin role, and so do their keys, after a restart. It cannot be changed through the API.
- **Format:** `op_live_` followed by 43 random characters. At most 5 active keys per person. They do not expire; you revoke them.
- **Shown only once:** the full key appears a single time, when you create it. The database stores only its `HMAC-SHA256` with `API_KEY_PEPPER` and the visible prefix (`op_live_` and the first 6 random characters), so nobody can read it back. **Changing `API_KEY_PEPPER` invalidates all the keys.**
- **The page** is plain HTML, JavaScript and CSS served from `public/account/` (no inline scripts or styles; the Content-Security-Policy only adds `https://avatars.githubusercontent.com` for images). It keeps the new key only on screen: not in web storage or in the URL.
- Run `pnpm db:migrate` to create the `api_keys` table (migration `006`).

```bash
  curl -H "x-api-key: op_live_..." http://localhost:8080/api/v1/chapters
```

## Volumes

Data that the scraper stores in `data/data.json` (`Volumes`), sorted by volume number. The `Cover` is the one its chapters have (`null` if the volume has no cover yet).

#### Get all volumes

```http
  GET /api/v1/volumes
```
| Parameter | Type | Description | optional | min | max | default |
| :-------- | :--- | :---------- | :------- | :-- | :-- | :------ |
| `page` | `integer` | select a page | `true` | `1` | - | `1` |
| `perPage` | `integer` | amount of elements per page | `true` | `1` | `10` | `10` |

```json
{
  "volumes": [ { "...": "see below" } ],
  "totalItems": 116,
  "pages": 12,
  "dataPerPage": 10,
  "currentPage": 1
}
```

#### Get a volume

```http
  GET /api/v1/volumes/:number
```
`number` must be an integer >= 1 (`400` otherwise, `404` if the volume does not exist).

```json
{
  "Volume": 1,
  "Japan": {
    "Title": "ROMANCE DAWN—冒険の夜明け—",
    "ReleaseDate": "1997-12-24",
    "Pages": 208,
    "Isbn": "978-4-08-872509-3"
  },
  "US": {
    "Title": "Romance Dawn",
    "ReleaseDate": "2003-06-30",
    "Pages": 216,
    "Isbn": "978-1-56931-901-7"
  },
  "CoverCharacters": ["Monkey D. Luffy", "Roronoa Zoro", "Nami"],
  "Chapters": [1, 2, 3, 4, 5, 6, 7, 8],
  "Cover": "https://res.cloudinary.com/<cloud>/image/upload/.../volume-1.png"
}
```
`Chapters` are chapter numbers: get the full chapters with `GET /api/v1/chapters?volume=Volume_1`. Dates are `YYYY-MM-DD` and any field of an edition can be `null` when the wiki doesn't have it yet.

## Arcs

Data that `pnpm scrap:arcs` stores in `data/data.json` (`Arcs`), in story order. The arc of a chapter is not saved inside the chapter: it is calculated from the chapter ranges of the arcs, so chapters returned by `/api/v1/chapters` also carry `Arc`, `ArcId` and `Saga`.

#### Get all arcs

```http
  GET /api/v1/arcs
```
| Parameter | Type | Description | optional | min | max | default |
| :-------- | :--- | :---------- | :------- | :-- | :-- | :------ |
| `page` | `integer` | select a page | `true` | `1` | - | `1` |
| `perPage` | `integer` | amount of elements per page | `true` | `1` | `10` | `10` |
| `saga` | `string` | only the arcs of a saga, e.g. `East Blue` (not case sensitive) | `true` | - | - | - |

`404` if there are no arcs (or none of that saga).

#### Get an arc

```http
  GET /api/v1/arcs/:id
```
`id` is lowercase words joined by hyphens, e.g. `romance-dawn` (`400` if malformed, `404` if the arc does not exist).

```json
{
  "id": "orange-town",
  "Arc": "Orange Town Arc",
  "Saga": "East Blue",
  "ChapterStart": 8,
  "ChapterEnd": 21,
  "VolumeStart": 1,
  "VolumeEnd": 3,
  "EpisodeStart": 4,
  "EpisodeEnd": 8,
  "EpisodeNotes": null,
  "Summary": "Luffy and his first crew member Zoro arrive at Orange Town...",
  "KeyPlotPoints": "Nami is introduced, and unofficially joins; ...",
  "Ongoing": false
}
```
`ChapterEnd` (and `EpisodeEnd` / `VolumeEnd`) is `null` while the arc is still running, and then `Ongoing` is `true`. `EpisodeNotes` keeps the wiki's note about fillers or recaps as plain text. `KeyPlotPoints` can be `null`.

#### Get the chapters of an arc

```http
  GET /api/v1/arcs/:id/chapters
  GET /api/v1/chapters?arc=:id
```
Same answer and same `page` / `perPage` parameters as `GET /api/v1/chapters`. `volume` and `arc` cannot be used together (`400`).

#### Get the characters of an arc

```http
  GET /api/v1/arcs/:id/characters
  GET /api/v1/characters?arc=:id
```
The characters that debut in the arc: same answer and same `page` / `perPage` / `sort` parameters as `GET /api/v1/characters`. `404` `arc <id> not found` for an unknown arc, and `404` `"No items found"` for an arc without characters.

## Characters

Data that `pnpm scrap:characters` stores in `data/data.json` (`Characters`), sorted alphabetically by `Name`. Only manga characters with a bounty field (including `Unknown`) or a Devil Fruit are included.

#### Get all characters

```http
  GET /api/v1/characters
```
| Parameter | Type | Description | optional | min | max | default |
| :-------- | :--- | :---------- | :------- | :-- | :-- | :------ |
| `page` | `integer` | select a page | `true` | `1` | - | `1` |
| `perPage` | `integer` | amount of elements per page | `true` | `1` | `10` | `10` |
| `name` | `string` | substring match (case-insensitive) across `Name`, `Epithet` and `Alias` | `true` | - | - | - |
| `status` | `string` | exact match (case-insensitive) against `Status` (e.g. `Alive`, `Deceased`) | `true` | - | - | - |
| `devilFruit` | `boolean` | `true` for characters with at least one Devil Fruit, `false` for none | `true` | - | - | - |
| `affiliation` | `string` | substring match (case-insensitive) against `Affiliations` | `true` | - | - | - |
| `fruit` | `string` | id of a devil fruit (e.g. `mera-mera-no-mi`): characters who have or had it | `true` | - | - | - |
| `fruitType` | `string` | `Paramecia`, `Zoan`, `Logia` or `Unknown` (case-insensitive): characters with at least one fruit of that type, current or former | `true` | - | - | - |
| `organization` | `string` | id of a crew or organization (e.g. `straw-hat-pirates`): its members, current and former | `true` | - | - | - |
| `arc` | `string` | id of an arc (e.g. `wano-country`): characters whose debut is in that arc | `true` | - | - | - |
| `saga` | `string` | name of a saga (e.g. `East Blue`, case-insensitive): characters whose debut arc belongs to it | `true` | - | - | - |
| `minBounty` | `integer` | `Bounty` greater than or equal to this value (`Bounty: null` is excluded) | `true` | `0` | - | - |
| `maxBounty` | `integer` | `Bounty` less than or equal to this value (`Bounty: null` is excluded) | `true` | `0` | - | - |
| `sort` | `string` | `name` (A-Z) or `bounty` (highest first, `null` bounties at the end) | `true` | - | - | `name` |

All filters can be combined (logical AND). Answers `400` on invalid query parameters (also when `minBounty` is greater than `maxBounty`).

Two different `404`: `fruit`, `organization` or `arc` with an id that does not exist answers `devil fruit <id> not found` / `organization <id> not found` / `arc <id> not found` (a mistyped id), while a valid filter without results, or no characters at all, answers `"No items found"`.

Examples:

```http
  GET /api/v1/characters?fruit=mera-mera-no-mi                   # who has or had the Mera Mera no Mi
  GET /api/v1/characters?fruitType=Logia&minBounty=100000000     # Logia users with a bounty over 100 million
  GET /api/v1/characters?arc=wano-country                        # characters that debut in Wano
  GET /api/v1/characters?organization=cross-guild&fruitType=Logia # Cross Guild members (current and former) with a Logia fruit
```

```json
{
  "characters": [ { "...": "see below" } ],
  "totalItems": 344,
  "pages": 35,
  "dataPerPage": 10,
  "currentPage": 1
}
```

`DevilFruits` of each character lists the fruits whose users include that character, current ones first. `Current` is `false` when the character used the fruit in the past (e.g. Portgas D. Ace and the Mera Mera no Mi). It comes from the `Users` of the `DevilFruits` key; without that key it is `[]`.

#### Get a character

```http
  GET /api/v1/characters/:id
```
`id` is lowercase words joined by hyphens, e.g. `monkey-d-luffy` (`400` if malformed, `404` if the character does not exist).

```json
{
  "id": "monkey-d-luffy",
  "Name": "Monkey D. Luffy",
  "JapaneseName": "モンキー・D・ルフィ",
  "RomanizedName": "Monkī Dī Rufi",
  "Epithet": "Straw Hat Luffy",
  "Alias": ["Lucy", "Luffy-tarou"],
  "HasBounty": true,
  "Bounty": 3000000000,
  "BountyAtLeast": false,
  "BountyStars": null,
  "Status": "Alive",
  "Age": 19,
  "Birthday": "May 5th",
  "HeightCm": 174,
  "Origin": "East Blue (Foosha Village)",
  "Affiliations": ["Straw Hat Pirates", "Four Emperors", "Dadan Family (former)"],
  "Occupations": ["Pirate Captain", "Emperor"],
  "DevilFruits": [
    {
      "id": "gomu-gomu-no-mi",
      "Name": "Gomu Gomu no Mi",
      "EnglishName": "Gum-Gum Fruit",
      "Meaning": "Rubber; Human; Nika",
      "Type": "Zoan",
      "SubType": "Mythical",
      "Current": true
    }
  ],
  "Organizations": [
    { "id": "straw-hat-pirates", "Name": "Straw Hat Pirates", "Kind": "crew", "Current": true }
  ],
  "DebutChapter": 1,
  "DebutEpisode": 1,
  "DebutArc": {
    "id": "romance-dawn",
    "Arc": "Romance Dawn Arc",
    "Saga": "East Blue"
  }
}
```

- `HasBounty`: `true` when the wiki infobox has a bounty field (even `Unknown`), `false` for characters included only because they have a Devil Fruit (such as Rob Lucci).
- `Bounty: null` with `HasBounty: true`: the current bounty on the wiki is `Unknown` (such as Monkey D. Dragon or Silvers Rayleigh). With `HasBounty: false`: the character has no bounty.
- `BountyAtLeast`: `true` when the current bounty is stated as `"At least ..."`.
- `BountyStars`: number of Cross Guild stars (`★`, 1-5) when applicable, otherwise `null`.
- `Organizations`: the crews and organizations the character belongs or belonged to, `{ id, Name, Kind, Current }` (current first, then by `Name`; `[]` if none). It comes from the `Members` of the `Organizations` key (see [Organizations](#organizations)); `Affiliations` is the text of the wiki and does not change.
- `DebutArc`: `{ id, Arc, Saga }` calculated dynamically from `DebutChapter` and the stored `Arcs` (or `null` when arcs are not loaded or no arc matches).

## Devil Fruits

Data that `pnpm scrap:fruits` and `pnpm images:fruits` store in `data/data.json` (`DevilFruits`), sorted alphabetically by `Name` unless `sort=debut` is used.

#### Get all devil fruits

```http
  GET /api/v1/devil-fruits
```
| Parameter | Type | Description | optional | min | max | default |
| :-------- | :--- | :---------- | :------- | :-- | :-- | :------ |
| `page` | `integer` | select a page | `true` | `1` | - | `1` |
| `perPage` | `integer` | amount of elements per page | `true` | `1` | `10` | `10` |
| `type` | `string` | `Paramecia`, `Zoan`, `Logia` or `Unknown` (case-insensitive) | `true` | - | - | - |
| `subType` | `string` | exact match (case-insensitive) against `SubType` (e.g. `Ancient`, `Mythical`, `Special`) | `true` | - | - | - |
| `name` | `string` | substring match (case-insensitive) across `Name`, `EnglishName`, `JapaneseName` and `Meaning` | `true` | - | - | - |
| `hasUser` | `boolean` | `true` for fruits that have a **current** user, `false` for the rest | `true` | - | - | - |
| `sort` | `string` | `name` (A-Z) or `debut` (by `DebutChapter`, ascending) | `true` | - | - | `name` |

All filters can be combined. Answers `400` on invalid query parameters and `404` (`"No items found"`) if there are no fruits or none match. There is no random endpoint: pick one on the client side.

```json
{
  "devilFruits": [ { "...": "see below" } ],
  "totalItems": 156,
  "pages": 16,
  "dataPerPage": 10,
  "currentPage": 1
}
```

#### Get a devil fruit

```http
  GET /api/v1/devil-fruits/:id
```
`id` is lowercase words joined by hyphens, e.g. `mera-mera-no-mi` (`400` if malformed, `404` if the fruit does not exist).

```json
{
  "id": "mera-mera-no-mi",
  "Name": "Mera Mera no Mi",
  "JapaneseName": "メラメラの実",
  "EnglishName": "Flame-Flame Fruit",
  "Meaning": "Sound of fire burning",
  "Type": "Logia",
  "SubType": null,
  "DebutChapter": 158,
  "DebutEpisode": 94,
  "FruitDebutChapter": 700,
  "Image": "https://res.cloudinary.com/<cloud>/image/upload/c_limit,w_600,q_auto,f_auto/.../devil-fruits/mera-mera-no-mi.png",
  "ImageOriginal": "https://res.cloudinary.com/<cloud>/image/upload/.../devil-fruits/mera-mera-no-mi.png",
  "Forms": [],
  "Users": [
    { "Name": "Sabo", "CharacterId": "sabo", "Current": true, "Note": null },
    { "Name": "Portgas D. Ace", "CharacterId": "portgas-d-ace", "Current": false, "Note": null }
  ]
}
```

- `Users`: everyone who has eaten the fruit, in the order of the wiki. `Current` is `true` for the present user and `false` for previous ones (a fruit can pass from one user to another). `Note` keeps the remark of the wiki (e.g. `Natural`, `Artificial`).
- `CharacterId`: id of the user in `/api/v1/characters/:id`, or `null` when that user is not in our characters (the `Name` is kept anyway).
- `Forms`: transformation forms of the user (mostly Zoan), each `{ Name, Image, ImageOriginal }` (for example `Beast Form`, `Human-Beast Form`). It is `[]` when there are none.
- `Image` / `ImageOriginal`: like `Cover` / `CoverOriginal`, `Image` is the Cloudinary image **reduced** (600 px wide, automatic quality and format) and `ImageOriginal` is the full size one. They also apply to each form. A fruit without image has `Image: null` and no `ImageOriginal`; if the images were saved with `--wiki-urls`, `Image` is the URL of the wiki and there is no `ImageOriginal`.

## Organizations

Crews (`Kind: "crew"`) and organizations (`Kind: "organization"`: Marines, Cross Guild, Baroque Works...) of the manga, with their leaders and members linked to the characters. Data that `pnpm scrap:organizations` stores in `data/data.json` (`Organizations`), sorted alphabetically by `Name` unless `sort` says otherwise.

#### Get all organizations

```http
  GET /api/v1/organizations
```
| Parameter | Type | Description | optional | min | max | default |
| :-------- | :--- | :---------- | :------- | :-- | :-- | :------ |
| `page` | `integer` | select a page | `true` | `1` | - | `1` |
| `perPage` | `integer` | amount of elements per page | `true` | `1` | `10` | `10` |
| `kind` | `string` | `crew` or `organization` (case-insensitive) | `true` | - | - | - |
| `name` | `string` | substring match (case-insensitive) across `Name`, `EnglishName` and `JapaneseName` | `true` | - | - | - |
| `status` | `string` | exact match (case-insensitive) against `Status` (e.g. `Active`, `Disbanded`) | `true` | - | - | - |
| `sort` | `string` | `name` (A-Z), `debut` (by `DebutChapter`, ascending) or `members` (most current members first) | `true` | - | - | `name` |

All filters can be combined. Answers `400` on invalid query parameters and `404` (`"No items found"`) if there are no organizations or none match.

```json
{
  "organizations": [ { "...": "see below" } ],
  "totalItems": 188,
  "pages": 19,
  "dataPerPage": 10,
  "currentPage": 1
}
```

#### Get an organization

```http
  GET /api/v1/organizations/:id
```
`id` is lowercase words joined by hyphens, e.g. `seven-warlords-of-the-sea` (`400` if malformed, `404` `organization <id> not found` if it does not exist).

```json
{
  "id": "seven-warlords-of-the-sea",
  "Name": "Seven Warlords of the Sea",
  "Kind": "organization",
  "JapaneseName": "王下七武海",
  "RomanizedName": "Ōka Shichibukai",
  "EnglishName": "Seven Warlords of the Sea",
  "DebutChapter": 49,
  "DebutEpisode": 23,
  "Status": "Disbanded",
  "Occupation": "Sanctioned Privateers",
  "Residency": null,
  "TotalBounty": 871000000,
  "TotalBountyAtLeast": true,
  "Image": "https://res.cloudinary.com/<cloud>/image/upload/c_limit,w_600,q_auto,f_auto/v1/one-piece-manga-api/organizations/seven-warlords-of-the-sea.png",
  "ImageOriginal": "https://res.cloudinary.com/<cloud>/image/upload/v1/one-piece-manga-api/organizations/seven-warlords-of-the-sea.png",
  "OtherImages": [],
  "Ships": [],
  "Leaders": [],
  "Affiliations": [
    { "Name": "World Government", "OrganizationId": "world-government", "Current": false }
  ],
  "MemberCount": 9,
  "CurrentMemberCount": 0
}
```
(The counts are illustrative.)

- `Kind`: `crew` (pages of `Template:Crew Box`) or `organization` (`Template:Organization Box`, and the groups of `Template:Simple Box`).
- `Status`: the one on the wiki; `Disbanded` when the wiki lists the group as a former one and has no status; otherwise `null`.
- `TotalBounty` / `TotalBountyAtLeast`: first amount of the total bounty of the group (`TotalBountyAtLeast` is `true` when it is stated as `"At least ..."`), or `null`.
- `Image` / `ImageOriginal`: the image of the group in the infobox of its wiki page, reduced for delivery (width `COVER_WIDTH`, 600 by default) and the original size. It is not always the flag, and that is why the field is not called `Flag`: it may be the Jolly Roger, the infobox picture or a portrait of the group. When the infobox has several images, `Image` is the one captioned `Current ...`, or the first one. A group without an image has `Image: null` (and no `ImageOriginal`). An image that is not on Cloudinary (`--wiki-urls`) is delivered as is, without `ImageOriginal`.
- `OtherImages`: `[{ Caption, Image, ImageOriginal }]`, the remaining images of the infobox (e.g. the `Former Jolly Roger`); `[]` if none. Each one is reduced and has its original like `Image`.
- `Leaders`: `{ Name, CharacterId, Role, Current }`. `Role` is the title on the wiki (`Captain`, `Leader(s)`, `Fleet Admiral`...); `Current` is `false` for former leaders (the Marines list Sakazuki as current and Sengoku as former). `CharacterId` is `null` when the leader is not in our characters.
- `Affiliations`: `{ Name, OrganizationId, Current }`, the groups this one belongs to. `OrganizationId` is `null` when the name is not a group of ours (the text is kept anyway, e.g. `Vinsmoke Family, Germa Kingdom`).
- `MemberCount` / `CurrentMemberCount`: all members (current and former) and only the current ones. The list itself is in `/members`.

#### Get the members of an organization

```http
  GET /api/v1/organizations/:id/members
```
The characters that belong or belonged to the group: same answer as `GET /api/v1/characters` (`characters`, `totalItems`...), with the `Organizations` field showing each character's `Current` flag.

| Parameter | Type | Description | optional | min | max | default |
| :-------- | :--- | :---------- | :------- | :-- | :-- | :------ |
| `page` | `integer` | select a page | `true` | `1` | - | `1` |
| `perPage` | `integer` | amount of elements per page | `true` | `1` | `10` | `10` |
| `sort` | `string` | `name` (A-Z) or `bounty` (highest first, `null` bounties at the end) | `true` | - | - | `name` |
| `current` | `boolean` | `true` only the current members, `false` only the former ones; without it, all of them | `true` | - | - | - |

`404` `organization <id> not found` for an unknown organization, and `404` `"No items found"` when no member matches (e.g. `current=true` in a disbanded group). Only characters of our `Characters` (those with a bounty or a Devil Fruit) can be members: the membership comes from their `Affiliations` text, resolving the wiki redirects of the names and comparing them exactly with the title of the group. An affiliation that is not a group (a place, a ship) stays only as text in `Affiliations`.

```http
  GET /api/v1/organizations/seven-warlords-of-the-sea/members                # every warlord: current and former
  GET /api/v1/organizations/seven-warlords-of-the-sea/members?current=false  # only the former ones
```

#### Organizations in the characters

Each character has `Organizations: [{ id, Name, Kind, Current }]` (current first, then by `Name`; `[]` if none). `Affiliations` (the text of the wiki) does not change. Illustrative example:

```json
"Organizations": [
  { "id": "cross-guild", "Name": "Cross Guild", "Kind": "organization", "Current": true },
  { "id": "baroque-works", "Name": "Baroque Works", "Kind": "organization", "Current": false },
  { "id": "seven-warlords-of-the-sea", "Name": "Seven Warlords of the Sea", "Kind": "organization", "Current": false }
]
```

`GET /api/v1/characters?organization=<id>` returns the members (current and former) of a group and can be combined with the other filters (see [Characters](#characters)).

## Search

One request to look for a text in every entity at once. Results are light (name, the field that matched and a link to the full entity) and grouped by type.

```http
  GET /api/v1/search?q=luffy
```
| Parameter | Type | Description | optional | min | max | default |
| :-------- | :--- | :---------- | :------- | :-- | :-- | :------ |
| `q` | `string` | text to look for (at least 2 letters or numbers once normalized) | `false` | `2` | `100` | - |
| `types` | `string` | comma separated list of `characters`, `devil-fruits`, `organizations`, `arcs`, `chapters`, `volumes` | `true` | - | - | all |
| `limit` | `integer` | maximum results **per type** | `true` | `1` | `20` | `5` |

Fields searched by type:

| `types` | Key in `results` | Fields | `Name` of the result | `url` |
| :------ | :--------------- | :----- | :------------------- | :---- |
| `characters` | `characters` | `Name`, `Epithet`, `Alias` (each one), `JapaneseName`, `RomanizedName` | `Name` | `/api/v1/characters/<id>` |
| `devil-fruits` | `devilFruits` | `Name`, `EnglishName`, `JapaneseName`, `Meaning` | `Name` | `/api/v1/devil-fruits/<id>` |
| `organizations` | `organizations` | `Name`, `EnglishName`, `JapaneseName`, `RomanizedName` | `Name` | `/api/v1/organizations/<id>` |
| `arcs` | `arcs` | `Arc`, `Saga` | `Arc` | `/api/v1/arcs/<id>` |
| `chapters` | `chapters` | `Text`, `TextRomaji`, `TextJapanese` | `Text` | `/api/v1/chapters/<id>` |
| `volumes` | `volumes` | `Japan.Title`, `US.Title` | `US.Title` or `Japan.Title` | `/api/v1/volumes/<Volume>` |

- **Normalization:** text and query are compared without accents or capitals and with punctuation as spaces (`Ōka Shichibukai` is `oka shichibukai`, `Monkey D. Luffy` is `monkey d luffy`). Japanese characters are kept.
- **Order inside each type:** best match first (equal, starts with the query, a word starts with it, contains it in another position), then the priority of the field that matched (the order of the `Fields` column above: the first one is the main field, so a match in `Name` goes before an equal match in an `Alias`), then shorter `Name`, then alphabetical. The best field of the entity counts, and it is reported in `match` (with the same score in several fields, the one with the highest priority). The typo search uses the same order, with the distance instead of the score.
- **Typos:** only when the normal search finds nothing in any of the requested types, it is repeated tolerating typos (1 error for queries of 4 to 7 characters, 2 for 8 or more, none for shorter ones) and the answer has `"fuzzy": true`. `fuzzy` is `true` whenever that second pass ran, even if it found nothing either (the lists are then empty). With any normal match, `fuzzy` is `false` and typos are not considered.
- `total` is the amount of matches of the type before `limit` is applied. `Image` (reduced, as in the other endpoints) is only present for devil fruits and organizations that have one. No results is `200` with empty lists; invalid `q`, `types` or `limit` is `400`.

```json
{
  "query": "ace",
  "fuzzy": false,
  "results": {
    "characters": {
      "total": 2,
      "items": [
        { "type": "characters", "id": "portgas-d-ace", "Name": "Portgas D. Ace", "match": "Name", "url": "/api/v1/characters/portgas-d-ace" }
      ]
    },
    "devilFruits": { "total": 0, "items": [] },
    "organizations": { "total": 0, "items": [] },
    "arcs": { "total": 0, "items": [] },
    "chapters": { "total": 0, "items": [] },
    "volumes": { "total": 0, "items": [] }
  }
}
```

## Credits and sources

- The text data (chapters, volumes, arcs, characters, devil fruits, crews and organizations) comes from the [One Piece Wiki](https://onepiece.fandom.com) (Fandom). Its content is available under the [CC BY-SA](https://creativecommons.org/licenses/by-sa/3.0/) license and it is obtained through the wiki's official MediaWiki API.
- The images (volume covers, devil fruits, crews and organizations, chapters) are also obtained from the One Piece Wiki and are the property of Eiichiro Oda / Shueisha.
- This project is not affiliated with, endorsed by or sponsored by the One Piece Wiki, Fandom, Eiichiro Oda or Shueisha. It is a non-profit project.
