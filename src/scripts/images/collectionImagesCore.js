// Generic logic of the image scripts (`pnpm images:fruits`, `pnpm images:organizations`). It receives the network
// and the upload as parameters, so the tests run without network or Cloudinary (this module must not import the
// cloudinary package).
import { API_URL, USER_AGENT } from "../scrap/fetchVolumesHtml.js";
import { sleep } from "../lib/dataDocument.js";

const MAX_TITLES_PER_QUERY = 50; // MediaWiki limit
const CONCURRENCY = 3;
const SAVE_EVERY = 20;

export function parseImageArgs(argv) {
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

const megabytes = (bytes) => (bytes / 1024 / 1024).toFixed(1);

// The images of one item: the main one and its other images
function imageJobs(item, { mainFile, otherFiles, publicIdFor }) {
    const jobs = [{ kind: "main", file: mainFile(item), publicId: publicIdFor(item) }];
    for (const [index, other] of otherFiles(item).entries()) {
        jobs.push({ kind: "other", name: other.name, file: other.file, publicId: publicIdFor(item, other, index) });
    }
    return jobs;
}

// Uploads (or, with wikiUrls, links) the images of `items`. The collection decides how it reads and stores them:
//   mainFile(item)               wiki file name of the main image (falsy: the item has no image and is skipped)
//   otherFiles(item)             [{ name, file }] of the extra images (fruit forms, other group images)
//   publicIdFor(item, other, i)  Cloudinary public id; `other` is undefined for the main image
//   hasImage(item)               true when the main image was already uploaded (skipped unless replace)
//   setResult(item, { main, others: [{ name, url }] })  stores the final URLs in the item
//   noun / alreadyDoneMessage    words of the progress messages
// Mutates the items; `save()` is called every 20 items and at the end.
export async function processCollectionImages(items, {
    mainFile, otherFiles = () => [], publicIdFor, hasImage, setResult,
    noun = "items", alreadyDoneMessage = "Every item with an image already has one",
    dryRun = false, replace = false, wikiUrls = false,
    fetchImpl = fetch, uploadImage, folder, save = async () => {}, pauseMs = 500, log = console.log, logError = console.error,
}) {
    const jobOptions = { mainFile, otherFiles, publicIdFor };
    const withFile = items.filter((item) => mainFile(item));
    const pending = withFile.filter((item) => replace || !hasImage(item));
    const summary = { total: items.length, withoutImageFile: items.length - withFile.length, skipped: withFile.length - pending.length, images: 0, bytes: 0, uploaded: 0, notFound: [], failed: [] };
    if (pending.length === 0) {
        log(alreadyDoneMessage);
        return summary;
    }

    const info = await fetchFileInfo(pending.flatMap((item) => imageJobs(item, jobOptions).map((job) => job.file)), { fetchImpl, pauseMs });
    const planned = [];
    for (const item of pending) {
        const jobs = imageJobs(item, jobOptions);
        const missing = jobs.filter((job) => !info.has(job.file));
        if (missing.some((job) => job.kind === "main")) {
            summary.notFound.push(item.id);
            continue;
        }
        for (const job of missing) summary.notFound.push(`${item.id}: ${job.name ?? job.file}`);
        planned.push({ item, jobs: jobs.filter((job) => info.has(job.file)) });
    }
    for (const { jobs } of planned) {
        for (const job of jobs) summary.bytes += info.get(job.file).size;
        summary.images += jobs.length;
    }
    log(`${planned.length} ${noun}, ${summary.images} images, ${megabytes(summary.bytes)} MB in total`);
    if (summary.notFound.length > 0) log(`Not found in the wiki: ${summary.notFound.join(", ")}`);
    if (dryRun) return summary;

    let saving = Promise.resolve();
    let done = 0;
    const queue = [...planned];

    async function processItem({ item, jobs }) {
        const urls = new Map();
        for (const job of jobs) {
            const { url } = info.get(job.file);
            urls.set(job.file, wikiUrls ? url : (await uploadImage(url, { folder, publicId: job.publicId, overwrite: replace })).url);
        }
        setResult(item, {
            main: urls.get(mainFile(item)),
            others: jobs.filter((job) => job.kind === "other").map((job) => ({ name: job.name, url: urls.get(job.file) })),
        });
        summary.uploaded += jobs.length;
    }

    async function worker() {
        while (queue.length > 0) {
            const next = queue.shift();
            try {
                await processItem(next);
                log(`  ok ${next.item.id}`);
            } catch (err) {
                summary.failed.push(next.item.id);
                logError(`  FAILED ${next.item.id}: ${err.message}`);
            }
            done++;
            if (done % SAVE_EVERY === 0) saving = saving.then(() => save());
        }
    }
    await Promise.all(Array.from({ length: wikiUrls ? 1 : CONCURRENCY }, worker));
    await saving;
    if (summary.uploaded > 0) await save();
    return summary;
}
