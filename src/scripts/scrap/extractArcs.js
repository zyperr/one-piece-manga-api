// Runs INSIDE the page (puppeteer serializes it), so it must be self-contained: no imports, no outside helpers.
// It only reads text; turning the text into numbers is done by normalizeArcs.js, which is easy to test.
//
// The "Story Arcs" page has an h3 per saga and, under it, an h4 per arc followed by a paragraph (the summary)
// and a list ("Chapters: 7 (1-7)", "Episodes: ...", "Volume: 1 (1)", "Key plot-points: ...").
export function extractArcs() {
    const clean = (text) => text.replace(/\s+/g, " ").trim();
    const arcs = [];
    let saga = null;

    for (const heading of document.querySelectorAll("h3, h4")) {
        const name = clean(heading.textContent.replace(/\[.*?\]/g, ""));
        if (heading.tagName === "H3") {
            saga = name;
            continue;
        }

        const summary = heading.nextElementSibling;
        const list = summary?.nextElementSibling;
        if (list?.tagName !== "UL") continue; // an h4 that is not an arc
        const items = [...list.children].map((item) => clean(item.textContent));
        const find = (label) => items.find((item) => item.startsWith(label)) ?? null;

        arcs.push({
            saga,
            anchor: heading.querySelector(".mw-headline")?.id ?? null,
            name,
            summary: summary.tagName === "P" ? clean(summary.textContent) : null,
            chapters: find("Chapters"),
            episodes: find("Episodes"),
            volumes: find("Volume"),
            keyPlotPoints: find("Key plot-points")?.replace(/^Key plot-points:\s*/, "") ?? null,
        });
    }
    return arcs;
}
