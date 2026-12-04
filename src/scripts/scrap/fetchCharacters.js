import { API_URL, USER_AGENT } from "./fetchVolumesHtml.js";
import { sleep } from "../lib/dataDocument.js";

const BASE_PARAMS = {
    action: "query",
    generator: "embeddedin",
    geinamespace: "0",
    geilimit: "50",
    prop: "pageprops",
    ppprop: "infoboxes",
    format: "json",
    formatversion: "2",
};

// Downloads every page transcluding `template` in batches of 50 through the official MediaWiki API.
export async function fetchInfoboxPages({ template, fetchImpl = fetch, pauseMs = 300 } = {}) {
    if (!template) throw new Error("template is required");
    const pages = [];
    let continuation = null;
    let batch = 0;

    do {
        batch += 1;
        const url = new URL(API_URL);
        url.search = new URLSearchParams({ ...BASE_PARAMS, geititle: template, ...(continuation ?? {}) });

        const response = await fetchImpl(url, { headers: { "user-agent": USER_AGENT, accept: "application/json" } });
        const contentType = response.headers.get("content-type") ?? "";
        if (!response.ok || !contentType.includes("json")) {
            throw new Error(
                `The wiki API did not answer with JSON on batch ${batch} (HTTP ${response.status}, ${contentType || "no content type"})`
            );
        }

        let data;
        try {
            data = await response.json();
        } catch (err) {
            throw new Error(`Invalid JSON from wiki API on batch ${batch}: ${err.message}`);
        }

        if (data?.error) {
            throw new Error(`MediaWiki API error on batch ${batch}: ${data.error.info ?? data.error.code}`);
        }

        for (const page of data?.query?.pages ?? []) {
            pages.push({ title: page.title, pageprops: page.pageprops ?? {} });
        }

        continuation = data?.continue ?? null;
        if (continuation && pauseMs > 0) await sleep(pauseMs);
    } while (continuation);

    return pages;
}

export const fetchCharacterPages = (options = {}) =>
    fetchInfoboxPages({ ...options, template: "Template:Char Box" });
