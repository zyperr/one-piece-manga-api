// Logic of `pnpm images:fruits`. It receives the network and the upload as parameters, so the tests
// run without network or Cloudinary (this module must not import the cloudinary package).
import { API_URL, USER_AGENT } from "./scrap/fetchVolumesHtml.js";
import { characterSlug } from "./scrap/normalizeCharacters.js";
import { sleep } from "./lib/dataDocument.js";

const MAX_TITLES_PER_QUERY = 50; // MediaWiki limit
const CONCURRENCY = 3;
const SAVE_EVERY = 20;

export function parseFruitImageArgs(argv) {
    return { dryRun: argv.includes("--dry-run"), replace: argv.includes("--replace"), wikiUrls: argv.includes("--wiki-urls") };
}

function chunk(items, size) {
    const chunks = [];
    for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
    return chunks;
}

// Asks the wiki's official API where the image files are.
// Returns Map(file name -> { url, size, width, height, mime }) with the files it found.
export async function fetchFileInfo(files, { fetchImpl = fetch, pauseMs = 500 } = {}) {
    const found = new Map();
    const batches = chunk([...new Set(files)], MAX_TITLES_PER_QUERY);
    for (const [index, batch] of batches.entries()) {
        if (index > 0) await sleep(pauseMs);
        const url = new URL(API_URL);
        url.search = new URLSearchParams({
            action: "query", prop: "imageinfo", iiprop: "url|size|mime", format: "json", formatversion: "2", redirects: "1",
            titles: batch.map((file) => `File:${file}`).join("|"),
        });
        const response = await fetchImpl(url, { headers: { "user-agent": USER_AGENT, accept: "application/json" } });
        const contentType = response.headers.get("content-type") ?? "";
        if (!response.ok || !contentType.includes("json")) {
            throw new Error(`The wiki API did not answer with JSON (HTTP ${response.status}, ${contentType || "no content type"})`);
        }
        const json = await response.json();
        if (json.error) throw new Error(`MediaWiki API error: ${json.error.info ?? json.error.code}`);

        // The API may normalize ("_" -> " ") or redirect the title: follow both to reach the page
        const renamed = new Map();
        for (const { from, to } of [...(json.query?.normalized ?? []), ...(json.query?.redirects ?? [])]) renamed.set(from, to);
        const pageByTitle = new Map((json.query?.pages ?? []).map((page) => [page.title, page]));
        for (const file of batch) {
            let title = `File:${file}`;
            for (let hops = 0; renamed.has(title) && hops < 5; hops++) title = renamed.get(title);
            const page = pageByTitle.get(title);
            const info = page?.imageinfo?.[0];
            if (!page || page.missing || !info?.url) continue;
            found.set(file, { url: info.url, size: info.size ?? 0, width: info.width, height: info.height, mime: info.mime });
        }
    }
    return found;
}

// The images of one fruit: the fruit itself and its transformation forms
function imageJobs(fruit) {
    const jobs = [{ kind: "main", file: fruit.ImageFile, publicId: fruit.id }];
    for (const form of fruit.FormFiles ?? []) {
        jobs.push({ kind: "form", name: form.Name, file: form.File, publicId: `${fruit.id}-${characterSlug(form.Name)}` });
    }
    return jobs;
}

const megabytes = (bytes) => (bytes / 1024 / 1024).toFixed(1);

// Uploads (or, with wikiUrls, links) the images of the fruits of `document.DevilFruits`.
// Mutates the fruits (Image, Forms); `save(document)` is called every 20 fruits and at the end.
export async function processFruitImages(document, {
    dryRun = false, replace = false, wikiUrls = false,
    fetchImpl = fetch, uploadImage, folder, save = async () => {}, pauseMs = 500, log = console.log, logError = console.error,
}) {
    const fruits = document.DevilFruits ?? [];
    const withFile = fruits.filter((fruit) => fruit.ImageFile);
    const pending = withFile.filter((fruit) => replace || !fruit.Image);
    const summary = { total: fruits.length, withoutImageFile: fruits.length - withFile.length, skipped: withFile.length - pending.length, images: 0, bytes: 0, uploaded: 0, notFound: [], failed: [] };
    if (pending.length === 0) {
        log("Every Devil Fruit with an image already has one");
        return summary;
    }

    const info = await fetchFileInfo(pending.flatMap((fruit) => imageJobs(fruit).map((job) => job.file)), { fetchImpl, pauseMs });
    const planned = [];
    for (const fruit of pending) {
        const jobs = imageJobs(fruit);
        const missing = jobs.filter((job) => !info.has(job.file));
        if (missing.some((job) => job.kind === "main")) {
            summary.notFound.push(fruit.id);
            continue;
        }
        for (const job of missing) summary.notFound.push(`${fruit.id}: ${job.name}`);
        planned.push({ fruit, jobs: jobs.filter((job) => info.has(job.file)) });
    }
    for (const { jobs } of planned) {
        for (const job of jobs) summary.bytes += info.get(job.file).size;
        summary.images += jobs.length;
    }
    log(`${planned.length} fruits, ${summary.images} images, ${megabytes(summary.bytes)} MB in total`);
    if (summary.notFound.length > 0) log(`Not found in the wiki: ${summary.notFound.join(", ")}`);
    if (dryRun) return summary;

    let saving = Promise.resolve();
    let done = 0;
    const queue = [...planned];

    async function processFruit({ fruit, jobs }) {
        const urls = new Map();
        for (const job of jobs) {
            const { url } = info.get(job.file);
            urls.set(job.file, wikiUrls ? url : (await uploadImage(url, { folder, publicId: job.publicId, overwrite: replace })).url);
        }
        fruit.Image = urls.get(fruit.ImageFile);
        fruit.Forms = jobs.filter((job) => job.kind === "form").map((job) => ({ Name: job.name, Image: urls.get(job.file) }));
        summary.uploaded += jobs.length;
    }

    async function worker() {
        while (queue.length > 0) {
            const item = queue.shift();
            try {
                await processFruit(item);
                log(`  ok ${item.fruit.id}`);
            } catch (err) {
                summary.failed.push(item.fruit.id);
                logError(`  FAILED ${item.fruit.id}: ${err.message}`);
            }
            done++;
            if (done % SAVE_EVERY === 0) saving = saving.then(() => save(document));
        }
    }
    await Promise.all(Array.from({ length: wikiUrls ? 1 : CONCURRENCY }, worker));
    await saving;
    if (summary.uploaded > 0) await save(document);
    return summary;
}
