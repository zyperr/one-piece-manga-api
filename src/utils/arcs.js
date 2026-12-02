// An arc ends at ChapterEnd; null means it is still running (no upper limit)
export const arcContains = (arc, chapter) => chapter >= arc.ChapterStart && (arc.ChapterEnd === null || chapter <= arc.ChapterEnd);

// The arc a chapter belongs to (undefined when the arcs were not loaded or none fits)
export const arcOfChapter = (arcs, chapter) => arcs.find((arc) => arcContains(arc, chapter));

// Adds the arc of the chapter to its data. The arc is not stored in the chapter: the ranges of the arcs are the single source of truth.
export function withArc(chapter, arcs) {
    const arc = arcOfChapter(arcs, chapter.Chapter);
    if (!arc) return chapter;
    return { ...chapter, Arc: arc.Arc, ArcId: arc.id, Saga: arc.Saga };
}

// Arc as the API returns it
export const presentArc = (arc) => ({ ...arc, Ongoing: arc.ChapterEnd === null });
