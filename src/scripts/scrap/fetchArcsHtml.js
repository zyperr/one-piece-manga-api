import { fetchWikiPage } from "./fetchWikiPage.js";

// HTML of the "Story Arcs" page
export const fetchArcsHtml = (options) => fetchWikiPage("Story_Arcs", "the story arcs page", options);
