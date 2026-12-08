import { API_URL, USER_AGENT } from "./fetchVolumesHtml.js";
import { sleep } from "../lib/dataDocument.js";
import { fetchInfoboxPages } from "./fetchCharacters.js";

export const CREW_TEMPLATE = "Template:Crew Box";
export const ORGANIZATION_TEMPLATE = "Template:Organization Box";
export const SIMPLE_TEMPLATE = "Template:Simple Box";

// Simple Box is also used for concepts (Belly, Log Pose): only the pages of these categories are groups
export const SIMPLE_BOX_CATEGORIES = [
    "Antagonist Groups",
    "Former Groups",
    "Pirate Groups",
    "Marine Groups",
    "World Government Groups",
    "Underworld Groups",
];
export const FORMER_GROUPS_CATEGORY = "Former Groups";

const REDIRECT_BATCH = 50;

async function getJson(params, { fetchImpl, label }) {
    const url = new URL(API_URL);
    url.search = new URLSearchParams(params);
    const response = await fetchImpl(url, { headers: { "user-agent": USER_AGENT, accept: "application/json" } });
    const contentType = response.headers.get("content-type") ?? "";
    if (!response.ok || !contentType.includes("json")) {
        throw new Error(`The wiki API did not answer with JSON on ${label} (HTTP ${response.status}, ${contentType || "no content type"})`);
    }
    let data;
    try {
        data = await response.json();
    } catch (err) {
        throw new Error(`Invalid JSON from wiki API on ${label}: ${err.message}`);
    }
    if (data?.error) throw new Error(`MediaWiki API error on ${label}: ${data.error.info ?? data.error.code}`);
    return data;
}

// Titles of the pages of a category (list=categorymembers), following `continue`.
export async function fetchCategoryMembers({ category, fetchImpl = fetch, pauseMs = 300 } = {}) {
    if (!category) throw new Error("category is required");
    const titles = [];
    let continuation = null;
    let batch = 0;

    do {
        batch += 1;
        const data = await getJson(
            {
                action: "query",
                list: "categorymembers",
                cmtitle: `Category:${category}`,
                cmtype: "page",
                cmlimit: "500",
                format: "json",
                formatversion: "2",
                ...(continuation ?? {}),
            },
            { fetchImpl, label: `category ${category} batch ${batch}` }
        );
        for (const member of data?.query?.categorymembers ?? []) titles.push(member.title);
        continuation = data?.continue ?? null;
        if (continuation && pauseMs > 0) await sleep(pauseMs);
    } while (continuation);

    return titles;
}

// Resolves names to page titles in batches of 50 (action=query&redirects=1).
// Returns a Map name -> title with only the names whose title is different (redirects and normalized titles).
export async function fetchRedirects({ names, fetchImpl = fetch, pauseMs = 300 } = {}) {
    // "|" separates the titles of a batch: a name that contains it cannot be asked
    const askable = [...new Set((names ?? []).filter((name) => name && !name.includes("|")))];
    const resolved = new Map();

    for (let start = 0; start < askable.length; start += REDIRECT_BATCH) {
        const batchNames = askable.slice(start, start + REDIRECT_BATCH);
        const data = await getJson(
            { action: "query", redirects: "1", titles: batchNames.join("|"), format: "json", formatversion: "2" },
            { fetchImpl, label: `redirects batch ${start / REDIRECT_BATCH + 1}` }
        );
        // first the title normalization (underscores, first letter), then the redirect of the normalized title
        const normalized = new Map((data?.query?.normalized ?? []).map((item) => [item.from, item.to]));
        const redirected = new Map((data?.query?.redirects ?? []).map((item) => [item.from, item.to]));
        for (const name of batchNames) {
            const normalizedName = normalized.get(name) ?? name;
            const title = redirected.get(normalizedName) ?? normalizedName;
            if (title !== name) resolved.set(name, title);
        }
        if (start + REDIRECT_BATCH < askable.length && pauseMs > 0) await sleep(pauseMs);
    }

    return resolved;
}

// The three templates, and the titles of the Simple Box group categories and of Former Groups.
export async function fetchOrganizationSources({ fetchImpl = fetch, pauseMs = 300 } = {}) {
    const options = { fetchImpl, pauseMs };
    const crew = await fetchInfoboxPages({ ...options, template: CREW_TEMPLATE });
    const organization = await fetchInfoboxPages({ ...options, template: ORGANIZATION_TEMPLATE });
    const simpleBox = await fetchInfoboxPages({ ...options, template: SIMPLE_TEMPLATE });

    const simpleBoxGroups = new Set();
    let formerGroups = new Set();
    for (const category of SIMPLE_BOX_CATEGORIES) {
        const titles = await fetchCategoryMembers({ ...options, category });
        for (const title of titles) simpleBoxGroups.add(title);
        if (category === FORMER_GROUPS_CATEGORY) formerGroups = new Set(titles);
    }
    return { pagesByKind: { crew, organization, simpleBox }, simpleBoxGroups, formerGroups };
}
