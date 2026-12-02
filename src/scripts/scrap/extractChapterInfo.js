// Reads the HTML of a chapter page of the One Piece wiki (e.g. "Chapter_1111") and returns the extra info of the chapter.
//
// It must be SELF-CONTAINED (no imports, no outer variables): puppeteer serializes it and runs it
// inside a page, where it reads the global `document`.
export function extractChapterInfo(chapterNumber) {
    // the text of the paragraph that follows a section heading
    const paragraphAfter = (id) => {
        const paragraph = document.getElementById(id)?.parentElement?.nextElementSibling;
        if (paragraph?.tagName !== "P") return null;
        return paragraph.textContent || null;
    };

    // the first image of the page is the cover page of the chapter: link to the file, resized to 350 px like the stored ones
    const link = document.querySelector("a.image");
    const href = link?.getAttribute("href") ?? "";
    const isChapterCover = link?.getAttribute("title") === `Chapter ${chapterNumber}` && href.includes("/revision/latest");

    return {
        ShortSummary: paragraphAfter("Short_Summary"),
        CoverPageInfo: paragraphAfter("Cover_Page"),
        coverChapter: isChapterCover ? href.replace("/revision/latest", "/revision/latest/scale-to-width-down/350") : null,
    };
}
