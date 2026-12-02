import { API_URL, USER_AGENT, htmlFromApiJson } from "./fetchVolumesHtml.js";

// Downloads the HTML of a wiki page ("Chapter_1111", "Story_Arcs") through the official MediaWiki API.
// `label` only names the page in the error messages.
export async function fetchWikiPage(title, label = title, { fetchImpl = fetch } = {}) {
    const url = new URL(API_URL);
    url.search = new URLSearchParams({ action: "parse", page: title, prop: "text", format: "json", formatversion: "2", redirects: "1" });

    const response = await fetchImpl(url, { headers: { "user-agent": USER_AGENT, accept: "application/json" } });
    const contentType = response.headers.get("content-type") ?? "";
    if (!response.ok || !contentType.includes("json")) {
        throw new Error(`The wiki API did not answer with JSON for ${label} (HTTP ${response.status}, ${contentType || "no content type"})`);
    }
    return htmlFromApiJson(await response.json());
}
