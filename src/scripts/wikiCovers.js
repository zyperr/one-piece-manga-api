import { API_URL, USER_AGENT } from "./scrap/fetchVolumesHtml.js";

const MAX_TITLES_PER_QUERY = 50; // MediaWiki limit
const EXTENSIONS = ["png", "jpg"];

// Command line of `pnpm covers:missing`
export function parseCoverArgs(argv) {
    const index = argv.indexOf("--volumes");
    const volumes = index === -1
        ? undefined
        : (argv[index + 1] ?? "").split(",").map((n) => parseInt(n, 10)).filter(Number.isInteger);
    return { dryRun: argv.includes("--dry-run"), replace: argv.includes("--replace"), all: argv.includes("--all"), volumes };
}

const isCloudUrl = (cover) => /^https?:\/\//.test(cover ?? "");

// Volumes where at least one chapter has no Cloudinary cover (sorted)
export function volumesWithoutCloudCover(document) {
    const missing = new Set();
    for (const chapter of document.Chapters) {
        if (!isCloudUrl(chapter.Cover)) missing.add(chapter.Volume);
    }
    return [...missing].sort((a, b) => a - b);
}

function chunk(items, size) {
    const chunks = [];
    for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
    return chunks;
}

// Asks the wiki's official API where the cover files ("File:Volume N.png") are.
// Returns Map(volume -> { url, size, width, height, mime }) with the volumes it found.
export async function fetchCoverInfo(volumes, { fetchImpl = fetch } = {}) {
    const found = new Map();
    for (const extension of EXTENSIONS) {
        const pending = volumes.filter((volume) => !found.has(volume));
        for (const batch of chunk(pending, MAX_TITLES_PER_QUERY)) {
            const url = new URL(API_URL);
            url.search = new URLSearchParams({
                action: "query", prop: "imageinfo", iiprop: "url|size|mime", format: "json", formatversion: "2", redirects: "1",
                titles: batch.map((volume) => `File:Volume ${volume}.${extension}`).join("|"),
            });
            const response = await fetchImpl(url, { headers: { "user-agent": USER_AGENT, accept: "application/json" } });
            const contentType = response.headers.get("content-type") ?? "";
            if (!response.ok || !contentType.includes("json")) {
                throw new Error(`The wiki API did not answer with JSON (HTTP ${response.status}, ${contentType || "no content type"})`);
            }
            const json = await response.json();
            if (json.error) throw new Error(`MediaWiki API error: ${json.error.info ?? json.error.code}`);

            for (const page of json.query?.pages ?? []) {
                const info = page.imageinfo?.[0];
                const volume = parseInt(page.title?.match(/^File:Volume (\d+)\./)?.[1] ?? "", 10);
                if (page.missing || !info?.url || Number.isNaN(volume)) continue;
                found.set(volume, { url: info.url, size: info.size, width: info.width, height: info.height, mime: info.mime });
            }
        }
    }
    return found;
}
