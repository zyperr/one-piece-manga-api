// Turns what extractArcs.js read ("Chapters: 14 (8-21)") into the arcs that are stored in data/data.json.

// "Chapters: 14 (8-21)" -> { start: 8, end: 21 };  "Volume: 1 (1)" -> { start: 1, end: 1 };  "(1126-)" -> end null (still running)
export function parseRange(text) {
    const inside = text?.match(/\(([^)]*)\)/)?.[1];
    if (!inside) return null;
    const numbers = inside.match(/\d+/g)?.map(Number);
    if (!numbers) return null;
    const open = inside.trim().endsWith("-");
    return { start: numbers[0], end: open ? null : numbers.at(-1) };
}

// "Episodes: 14 (1-4, 6-8); Episodes 5 is a filler." -> { start: 1, end: 8, notes: "Episodes 5 is a filler." }
export function parseEpisodes(text) {
    const range = parseRange(text);
    if (!range) return { start: null, end: null, notes: null };
    const notes = text.slice(text.indexOf(")") + 1).replace(/^[\s;.]+/, "").trim();
    return { start: range.start, end: range.end, notes: notes || null };
}

// "Romance_Dawn_Arc" -> "romance-dawn", "Post-Enies_Lobby_Arc" -> "post-enies-lobby"
export function arcSlug(anchorOrName) {
    return anchorOrName
        .replace(/_/g, " ")
        .replace(/\s+arc$/i, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
}

// raw arcs (extractArcs) -> { arcs, skipped }. Entries without a chapter range (TV specials, recaps) are skipped.
export function normalizeArcs(rawArcs) {
    const arcs = [];
    const skipped = [];
    for (const raw of rawArcs) {
        const chapters = parseRange(raw.chapters);
        if (!chapters) {
            skipped.push(raw.name);
            continue;
        }
        const volumes = parseRange(raw.volumes);
        const episodes = parseEpisodes(raw.episodes);
        arcs.push({
            id: arcSlug(raw.anchor ?? raw.name),
            Arc: raw.name,
            Saga: raw.saga?.replace(/\s+Saga$/i, "") ?? null,
            ChapterStart: chapters.start,
            ChapterEnd: chapters.end,
            VolumeStart: volumes?.start ?? null,
            VolumeEnd: volumes ? volumes.end : null,
            EpisodeStart: episodes.start,
            EpisodeEnd: episodes.end,
            EpisodeNotes: episodes.notes,
            Summary: raw.summary,
            KeyPlotPoints: raw.keyPlotPoints,
        });
    }

    const repeated = arcs.map((arc) => arc.id).filter((id, index, ids) => ids.indexOf(id) !== index);
    if (repeated.length > 0) throw new Error(`Two arcs have the same id: ${[...new Set(repeated)].join(", ")}`);

    arcs.sort((a, b) => a.ChapterStart - b.ChapterStart);
    return { arcs, skipped };
}

// Problems between consecutive arcs: a hole or an overlap in the chapters. An empty list means the arcs fit together.
export function findChapterGaps(arcs) {
    const problems = [];
    for (let i = 1; i < arcs.length; i++) {
        const previous = arcs[i - 1];
        const current = arcs[i];
        if (previous.ChapterEnd === null) {
            problems.push(`${previous.Arc} has no end but ${current.Arc} starts after it`);
            continue;
        }
        if (current.ChapterStart !== previous.ChapterEnd + 1) {
            problems.push(`${previous.Arc} ends at ${previous.ChapterEnd} and ${current.Arc} starts at ${current.ChapterStart}`);
        }
    }
    return problems;
}
