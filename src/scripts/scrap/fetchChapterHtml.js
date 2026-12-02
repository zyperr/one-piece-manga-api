import { API_URL, USER_AGENT, htmlFromApiJson } from "./fetchVolumesHtml.js";

// Downloads the HTML of a chapter page ("Chapter_1111") through the official MediaWiki API of the wiki.
export async function fetchChapterHtml(chapter, { fetchImpl = fetch } = {}) {
    const url = new URL(API_URL);
    url.search = new URLSearchParams({ action: "parse", page: `Chapter_${chapter}`, prop: "text", format: "json", formatversion: "2", redirects: "1" });

    const response = await fetchImpl(url, { headers: { "user-agent": USER_AGENT, accept: "application/json" } });
    const contentType = response.headers.get("content-type") ?? "";
    if (!response.ok || !contentType.includes("json")) {
        throw new Error(`The wiki API did not answer with JSON for chapter ${chapter} (HTTP ${response.status}, ${contentType || "no content type"})`);
    }
    return htmlFromApiJson(await response.json());
}
