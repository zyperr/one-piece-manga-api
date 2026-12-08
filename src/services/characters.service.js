import { pagination } from "../utils/pagination.js";
import { httpError } from "../utils/httpError.js";
import { arcOfChapter } from "../utils/arcs.js";

const noArcs = { findAll: async () => [], findById: async () => undefined };
const noFruits = { findById: async () => undefined };
const noOrganizations = { findById: async () => undefined };

function matchesName(character, query) {
    const needle = query.toLowerCase();
    const fields = [character.Name, character.Epithet, ...(character.Alias ?? [])];
    return fields.some((value) => value?.toLowerCase().includes(needle));
}

function matchesAffiliation(character, query) {
    const needle = query.toLowerCase();
    return (character.Affiliations ?? []).some((item) => item.toLowerCase().includes(needle));
}

const hasFruitOfType = (character, type) => (character.DevilFruits ?? []).some((fruit) => fruit.Type?.toLowerCase() === type.toLowerCase());

// Bounty: null never matches a range
function matchesBounty(character, { minBounty, maxBounty }) {
    if (minBounty === undefined && maxBounty === undefined) return true;
    if (character.Bounty === null || character.Bounty === undefined) return false;
    if (minBounty !== undefined && character.Bounty < minBounty) return false;
    return maxBounty === undefined || character.Bounty <= maxBounty;
}

// Member of the organization; with `current` only the current (true) or the former (false) ones
function isMemberOf(character, organization, current) {
    return (character.Organizations ?? []).some((item) => item.id === organization && (current === undefined || item.Current === current));
}

function filterCharacters(characters, { name, status, devilFruit, affiliation, fruit, fruitType, organization, current, arc, saga, minBounty, maxBounty }, arcs) {
    return characters.filter((character) => {
        if (name && !matchesName(character, name)) return false;
        if (status && character.Status?.toLowerCase() !== status.toLowerCase()) return false;
        if (devilFruit !== undefined && ((character.DevilFruits?.length ?? 0) > 0) !== devilFruit) return false;
        if (affiliation && !matchesAffiliation(character, affiliation)) return false;
        if (fruit && !(character.DevilFruits ?? []).some((item) => item.id === fruit)) return false;
        if (fruitType && !hasFruitOfType(character, fruitType)) return false;
        if (organization && !isMemberOf(character, organization, current)) return false;
        if (!matchesBounty(character, { minBounty, maxBounty })) return false;
        if (!arc && !saga) return true;
        const debutArc = arcOfChapter(arcs, character.DebutChapter);
        if (arc && debutArc?.id !== arc) return false;
        if (saga && debutArc?.Saga?.toLowerCase() !== saga.toLowerCase()) return false;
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
export function createCharactersService({ charactersRepository, arcsRepository = noArcs, devilFruitsRepository = noFruits, organizationsRepository = noOrganizations }) {
    return {
        async list({ page = 1, perPage = 10, name, status, devilFruit, affiliation, fruit, fruitType, organization, current, arc, saga, minBounty, maxBounty, sort = "name" } = {}) {
            // an unknown id is a mistake of the client, not an empty result: check before filtering
            if (fruit && !(await devilFruitsRepository.findById(fruit))) {
                throw httpError(404, `devil fruit ${fruit} not found`);
            }
            if (organization && !(await organizationsRepository.findById(organization))) {
                throw httpError(404, `organization ${organization} not found`);
            }
            if (arc && !(await arcsRepository.findById(arc))) {
                throw httpError(404, `arc ${arc} not found`);
            }
            const all = await charactersRepository.findAll();
            const arcs = await arcsRepository.findAll();
            const filtered = filterCharacters(all, { name, status, devilFruit, affiliation, fruit, fruitType, organization, current, arc, saga, minBounty, maxBounty }, arcs);
            if (filtered.length === 0) {
                throw httpError(404, "No items found");
            }
            const ordered = sortCharacters(filtered, sort);
            const paged = pagination(ordered, page, perPage);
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
