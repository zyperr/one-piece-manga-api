import { fetchWikiPage } from "./fetchWikiPage.js";

// HTML of the page of a chapter ("Chapter_1111")
export const fetchChapterHtml = (chapter, options) => fetchWikiPage(`Chapter_${chapter}`, `chapter ${chapter}`, options);
