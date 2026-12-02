const FIELDS = ["ShortSummary", "CoverPageInfo", "coverChapter"];

// Command line of `pnpm scrap:chapters`
export function parseChapterArgs(argv) {
    const number = (flag) => {
        const index = argv.indexOf(flag);
        const value = index === -1 ? NaN : parseInt(argv[index + 1], 10);
        return Number.isInteger(value) ? value : undefined;
    };
    return { dryRun: argv.includes("--dry-run"), all: argv.includes("--all"), from: number("--from"), to: number("--to") };
}

// Chapter numbers to fetch (sorted): the ones of the range, or all of them, or only those still without a summary
export function chaptersToFetch(chapters, { all = false, from, to } = {}) {
    const inRange = (chapter) => (from === undefined || chapter.Chapter >= from) && (to === undefined || chapter.Chapter <= to);
    const selected = chapters.filter((chapter) => {
        if (from !== undefined || to !== undefined) return inRange(chapter);
        return all || !chapter.ShortSummary;
    });
    return selected.map((chapter) => chapter.Chapter).sort((a, b) => a - b);
}

// Copies the scraped fields into the chapters. A field the wiki did not have (null) never erases a stored one.
// Returns how many chapters changed.
export function applyChapterInfo(chapters, infoByChapter) {
    let changed = 0;
    for (const chapter of chapters) {
        const info = infoByChapter.get(chapter.Chapter);
        if (!info) continue;
        let touched = false;
        for (const field of FIELDS) {
            if (info[field] == null || chapter[field] === info[field]) continue;
            chapter[field] = info[field];
            touched = true;
        }
        if (touched) changed++;
    }
    return changed;
}
