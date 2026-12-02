// Reads the "Chapters and Volumes/Volumes" page of the One Piece wiki and returns { chapters, volumes }.
//
// It must be SELF-CONTAINED (no imports, no outer variables): puppeteer serializes it and runs it
// inside a page, where it reads the global `document`.
export function extractVolumes() {
    const MONTHS = { January: 1, February: 2, March: 3, April: 4, May: 5, June: 6, July: 7, August: 8, September: 9, October: 10, November: 11, December: 12 };

    const text = (node) => (node?.textContent ?? "").replace(/\s+/g, " ").trim();
    const withoutNotes = (value) => value.replace(/\[[^\]]*\]/g, "").trim(); // "June 30, 2003[1]" -> "June 30, 2003"
    const toInt = (value) => {
        const number = parseInt(withoutNotes(value).replace(/,/g, ""), 10);
        return Number.isNaN(number) ? null : number;
    };
    const toIsoDate = (value) => {
        const match = withoutNotes(value).match(/^([A-Za-z]+) (\d{1,2}), (\d{4})$/);
        if (!match || !MONTHS[match[1]]) return null;
        return `${match[3]}-${String(MONTHS[match[1]]).padStart(2, "0")}-${match[2].padStart(2, "0")}`;
    };
    const orNull = (value) => value || null;
    // Japanese titles come with furigana inside <ruby>: keep only the base text
    const textWithoutReadings = (node) => {
        if (!node) return null;
        const copy = node.cloneNode(true);
        copy.querySelectorAll("rt, rp").forEach((el) => el.remove());
        return orNull(text(copy));
    };

    const volumes = [];
    const chapters = [];

    for (const tbody of document.querySelectorAll("table tbody")) {
        const volume = parseInt(text(tbody.firstElementChild).match(/^Volume (\d+)$/)?.[1] ?? "", 10);
        if (Number.isNaN(volume)) continue;

        const rows = [...tbody.children];
        const rowByLabel = (label) => rows.find((tr) => text(tr.firstElementChild) === label);
        // edition rows: [label, title, release date, pages, isbn]
        const edition = (label) => {
            const cells = [...(rowByLabel(label)?.children ?? [])].map(text);
            return {
                Title: orNull(cells[1]),
                ReleaseDate: toIsoDate(cells[2] ?? ""),
                Pages: toInt(cells[3] ?? ""),
                Isbn: orNull(withoutNotes(cells[4] ?? "")),
            };
        };
        const japan = edition("Japan");
        const us = edition("US");

        const chaptersRow = rows.find((tr) => text(tr.querySelector("dl dt")) === "Chapters");
        if (!chaptersRow) continue;

        const coverCell = [...chaptersRow.children].find((td) => /^Cover character/i.test(text(td)));
        const coverCharacters = [...(coverCell?.querySelectorAll("li") ?? [])].map(text).filter(Boolean);

        // Same fields the API has always served; the US edition first, the Japanese one when it has no US edition yet
        const totalPages = us.Pages ?? japan.Pages;
        const volumeTitle = us.Title ?? japan.Title;

        const chapterNumbers = [];
        for (const item of chaptersRow.querySelectorAll("li")) {
            const link = item.querySelector("a[title^='Chapter ']");
            const number = parseInt(link?.title.match(/^Chapter (\d+)$/)?.[1] ?? "", 10);
            if (Number.isNaN(number)) continue;
            chapterNumbers.push(number);
            chapters.push({
                Text: text(link),
                Chapter: number,
                Volume: volume,
                CoverCharacters: coverCharacters,
                TotalPagesPerVolume: totalPages,
                VolumeTitle: volumeTitle,
                TextJapanese: textWithoutReadings(item.querySelector(".t_nihongo_kanji")),
                TextRomaji: orNull(text(item.querySelector(".t_nihongo_romaji"))),
            });
        }

        // other tables of the page also start with "Volume N" (SBS, data books...): without chapters it is not a manga volume
        if (chapterNumbers.length === 0) continue;

        volumes.push({ Volume: volume, Japan: japan, US: us, CoverCharacters: coverCharacters, Chapters: chapterNumbers });
    }

    return { chapters, volumes };
}
