
# API - One Piece - manga

A One piece API that provides you all the current chapter and volumes to 109 with the amount of pages,title,cover,volume title and other.




## Appendix

The information is extracted from <a href="https://onepiece.fandom.com/wiki/Chapters_and_Volumes/Volumes">One Piece wiki</a> by scrapping it with puppeteer and it is stored in a json file (`data/data.json`). The API is built with express.js and node.js, and the volume covers are hosted on [Cloudinary](https://cloudinary.com/), so the repository stays light.

## Project structure

```
src/
  server.js          entry point: wires the dependencies and starts the server
  app.js             builds the Express app (no listen, easy to test)
  config/            environment variables and Cloudinary setup
  routes/            URL -> controller
  controllers/       read the request / write the response
  services/          business logic (chapters, volumes, arcs, characters, image upload)
  repositories/      data access: one JSON store shared by the entity repositories
  middlewares/       auth (API key), upload, validation (Joi), error handling
  schemas/           Joi schemas (query and body validation)
  utils/             pagination, errors, atomic file writes
  scripts/           scraping and one-off scripts (not used by the server)
data/data.json       chapters, volumes, arcs and characters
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
| `API_KEY` | for POST | Secret that protects the write endpoints. Without it they answer `503`. |
| `CLOUDINARY_URL` | for uploads | `cloudinary://<key>:<secret>@<cloud>` from your Cloudinary dashboard. Or use `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` and `CLOUDINARY_API_SECRET`. |
| `CLOUDINARY_FOLDER` | no | Folder for the covers. Default `one-piece-manga-api/volumes`. |
| `PORT` | no | Default `8080`. |
| `UPLOAD_MAX_BYTES` | no | Max size of an uploaded image. Default 5 MB. |
| `COVER_WIDTH` | no | Width in px of the covers the API delivers. Default `600`. |

Start the server

```bash
  pnpm dev
```
and run the tests with `pnpm test`.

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
Fetches every page using `Template:Char Box` from the wiki's official MediaWiki API (`pageprops.infoboxes`, no browser needed) and stores them in `data/data.json` (`Characters`). Only characters that have a `bounty` field (including `Unknown`, saved with `Bounty: null`) and a manga debut (`Chapter <n>`) are included; movie/game-only characters and characters without a bounty are skipped. It never saves an empty result.

What it stores in `data/data.json`:
- `Chapters`: every chapter, now also with `TextJapanese` and `TextRomaji`.
- `Arcs`: one entry per story arc (see [Arcs](#arcs)).
- `Characters`: manga characters with bounties (see [Characters](#characters)).
- `Volumes`: one entry per volume with `Japan` and `US` editions (`Title`, `ReleaseDate` as `YYYY-MM-DD`, `Pages`, `Isbn`), `CoverCharacters` and the numbers of its `Chapters`.

## API Reference
### little thing you'll need to know.
`Cover` is the url of the volume cover on Cloudinary, **reduced** (600 px wide, automatic quality and format: a few KB instead of several MB), so you can use it directly in an `<img>`. `CoverOriginal` is the full size image. Chapters and volumes without a Cloudinary image have neither of the two.
#### Get all items

```http
  GET /api/chapters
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
  GET /api/chapters/:id
```
### path Parameters
| Parameter | Type     | Description                       | optional |
| :-------- | :------- | :-------------------------------- | :------- |
| `id`      | `string` | **Required**. Id of item to fetch | `false` |

### Post chapter

Requires the `x-api-key` header (the `API_KEY` of your `.env`). Without it, or with a wrong one, the API answers `401`; if the server has no `API_KEY` configured it answers `503`.

 **Endpoint**: /api/chapters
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
curl -X POST http://localhost:8080/api/chapters \
  -H "x-api-key: $API_KEY" \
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
| `401` | Missing or invalid API key |
| `409` | The chapter number already exists |
| `413` | Image bigger than the limit |
| `502` | Cloudinary rejected the upload |
| `503` | `API_KEY` or Cloudinary not configured |


## Volumes

Data that the scraper stores in `data/data.json` (`Volumes`), sorted by volume number. The `Cover` is the one its chapters have (`null` if the volume has no cover yet).

#### Get all volumes

```http
  GET /api/volumes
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
  GET /api/volumes/:number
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
`Chapters` are chapter numbers: get the full chapters with `GET /api/chapters?volume=Volume_1`. Dates are `YYYY-MM-DD` and any field of an edition can be `null` when the wiki doesn't have it yet.

## Arcs

Data that `pnpm scrap:arcs` stores in `data/data.json` (`Arcs`), in story order. The arc of a chapter is not saved inside the chapter: it is calculated from the chapter ranges of the arcs, so chapters returned by `/api/chapters` also carry `Arc`, `ArcId` and `Saga`.

#### Get all arcs

```http
  GET /api/arcs
```
| Parameter | Type | Description | optional | min | max | default |
| :-------- | :--- | :---------- | :------- | :-- | :-- | :------ |
| `page` | `integer` | select a page | `true` | `1` | - | `1` |
| `perPage` | `integer` | amount of elements per page | `true` | `1` | `10` | `10` |
| `saga` | `string` | only the arcs of a saga, e.g. `East Blue` (not case sensitive) | `true` | - | - | - |

`404` if there are no arcs (or none of that saga).

#### Get an arc

```http
  GET /api/arcs/:id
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
  GET /api/arcs/:id/chapters
  GET /api/chapters?arc=:id
```
Same answer and same `page` / `perPage` parameters as `GET /api/chapters`. `volume` and `arc` cannot be used together (`400`).

## Characters

Data that `pnpm scrap:characters` stores in `data/data.json` (`Characters`), sorted alphabetically by `Name`. Only manga characters with a bounty field (including `Unknown`) are included.

#### Get all characters

```http
  GET /api/characters
```
| Parameter | Type | Description | optional | min | max | default |
| :-------- | :--- | :---------- | :------- | :-- | :-- | :------ |
| `page` | `integer` | select a page | `true` | `1` | - | `1` |
| `perPage` | `integer` | amount of elements per page | `true` | `1` | `10` | `10` |
| `name` | `string` | substring match (case-insensitive) across `Name`, `Epithet` and `Alias` | `true` | - | - | - |
| `status` | `string` | exact match (case-insensitive) against `Status` (e.g. `Alive`, `Deceased`) | `true` | - | - | - |
| `devilFruit` | `boolean` | `true` for characters with at least one Devil Fruit, `false` for none | `true` | - | - | - |
| `affiliation` | `string` | substring match (case-insensitive) against `Affiliations` | `true` | - | - | - |
| `sort` | `string` | `name` (A-Z) or `bounty` (highest first, `null` bounties at the end) | `true` | - | - | `name` |

All filters can be combined. Answers `400` on invalid query parameters and `404` (`"No items found"`) if there are no characters or none match.

```json
{
  "characters": [ { "...": "see below" } ],
  "totalItems": 344,
  "pages": 35,
  "dataPerPage": 10,
  "currentPage": 1
}
```

#### Get a character

```http
  GET /api/characters/:id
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
      "Name": "Gomu Gomu no Mi",
      "EnglishName": "Gum-Gum Fruit",
      "Meaning": "Rubber; Human; Nika",
      "Type": "Paramecia (Mythical Zoan)"
    }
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

- `Bounty: null`: characters whose current bounty on the wiki is `Unknown` (such as Monkey D. Dragon or Silvers Rayleigh).
- `BountyAtLeast`: `true` when the current bounty is stated as `"At least ..."`.
- `BountyStars`: number of Cross Guild stars (`★`, 1-5) when applicable, otherwise `null`.
- `DebutArc`: `{ id, Arc, Saga }` calculated dynamically from `DebutChapter` and the stored `Arcs` (or `null` when arcs are not loaded or no arc matches).
