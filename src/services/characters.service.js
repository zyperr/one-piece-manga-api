import { pagination } from "../utils/pagination.js";
import { httpError } from "../utils/httpError.js";
import { arcOfChapter } from "../utils/arcs.js";

const noArcs = { findAll: async () => [] };

function matchesName(character, query) {
    const needle = query.toLowerCase();
    const fields = [character.Name, character.Epithet, ...(character.Alias ?? [])];
    return fields.some((value) => value?.toLowerCase().includes(needle));
}

function matchesAffiliation(character, query) {
    const needle = query.toLowerCase();
    return (character.Affiliations ?? []).some((item) => item.toLowerCase().includes(needle));
}

function filterCharacters(characters, { name, status, devilFruit, affiliation }) {
    return characters.filter((character) => {
        if (name && !matchesName(character, name)) return false;
        if (status && character.Status?.toLowerCase() !== status.toLowerCase()) return false;
        if (devilFruit !== undefined && ((character.DevilFruits?.length ?? 0) > 0) !== devilFruit) return false;
        if (affiliation && !matchesAffiliation(character, affiliation)) return false;
        return true;
    });
}

function sortCharacters(characters, sort) {
    if (sort !== "bounty") return characters;
    return [...characters].sort((a, b) => {
        if (a.Bounty === null && b.Bounty === null) return a.Name.localeCompare(b.Name);
        if (a.Bounty === null) return 1;
        if (b.Bounty === null) return -1;
        if (b.Bounty !== a.Bounty) return b.Bounty - a.Bounty;
        return a.Name.localeCompare(b.Name);
    });
}

function withDebutArc(character, arcs) {
    const arc = arcOfChapter(arcs, character.DebutChapter);
    return {
        ...character,
        DebutArc: arc ? { id: arc.id, Arc: arc.Arc, Saga: arc.Saga } : null,
    };
}

// Business logic of the manga characters with bounties
export function createCharactersService({ charactersRepository, arcsRepository = noArcs }) {
    return {
        async list({ page = 1, perPage = 10, name, status, devilFruit, affiliation, sort = "name" } = {}) {
            const all = await charactersRepository.findAll();
            const filtered = filterCharacters(all, { name, status, devilFruit, affiliation });
            if (filtered.length === 0) {
                throw httpError(404, "No items found");
            }
            const ordered = sortCharacters(filtered, sort);
            const paged = pagination(ordered, page, perPage);
            const arcs = await arcsRepository.findAll();
            return {
                characters: paged.elements.map((character) => withDebutArc(character, arcs)),
                totalItems: paged.totalItems,
                pages: paged.pages,
                dataPerPage: paged.elements.length,
                currentPage: paged.currentPage,
            };
        },

        async getById(id) {
            const character = await charactersRepository.findById(id);
            if (!character) {
                throw httpError(404, `character ${id} not found`);
            }
            return withDebutArc(character, await arcsRepository.findAll());
        },
    };
}
