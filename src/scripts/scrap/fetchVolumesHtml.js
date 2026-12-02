import { readFile } from "fs/promises";

export const API_URL = "https://onepiece.fandom.com/api.php";
const PAGE = "Chapters_and_Volumes/Volumes";
// MediaWiki asks API clients to say who they are
export const USER_AGENT = "one-piece-manga-api/1.0 (+https://github.com/zyperr/one-piece-manga-api)";

// Downloads the HTML of the volumes page through the official MediaWiki API of the wiki.
export async function fetchVolumesHtml({ fetchImpl = fetch } = {}) {
    const url = new URL(API_URL);
    url.search = new URLSearchParams({ action: "parse", page: PAGE, prop: "text", format: "json", formatversion: "2", redirects: "1" });

    const response = await fetchImpl(url, { headers: { "user-agent": USER_AGENT, accept: "application/json" } });
    const contentType = response.headers.get("content-type") ?? "";
    if (!response.ok || !contentType.includes("json")) {
        throw new Error(
            `The wiki API did not answer with JSON (HTTP ${response.status}, ${contentType || "no content type"}). ` +
            `If Cloudflare is asking for a verification, open ${url} in your normal browser, save the JSON and run: pnpm scrap --file <saved file>`
        );
    }
    return htmlFromApiJson(await response.json());
}

// The "text" of the API answer is the HTML of the page
export function htmlFromApiJson(json) {
    if (json?.error) {
        throw new Error(`MediaWiki API error: ${json.error.info ?? json.error.code}`);
    }
    const html = json?.parse?.text;
    if (typeof html !== "string" || html.length === 0) {
        throw new Error("The wiki API answered without the page content");
    }
    return html;
}

// Offline alternative: a file with the API answer (JSON) or with the page HTML
export async function htmlFromFile(file) {
    const content = await readFile(file, "utf-8");
    if (!content.trimStart().startsWith("{")) {
        return content;
    }
    return htmlFromApiJson(JSON.parse(content));
}
