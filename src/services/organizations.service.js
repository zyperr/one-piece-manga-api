import { pagination } from "../utils/pagination.js";
import { httpError } from "../utils/httpError.js";
import { withDeliveryImage } from "../utils/coverUrl.js";

function matchesName(organization, query) {
    const needle = query.toLowerCase();
    return [organization.Name, organization.EnglishName, organization.JapaneseName].some((value) => value?.toLowerCase().includes(needle));
}

function filterOrganizations(organizations, { kind, name, status }) {
    return organizations.filter((organization) => {
        if (kind && organization.Kind !== kind) return false;
        if (status && organization.Status?.toLowerCase() !== status.toLowerCase()) return false;
        if (name && !matchesName(organization, name)) return false;
        return true;
    });
}

function sortOrganizations(organizations, sort) {
    if (sort === "debut") {
        return [...organizations].sort((a, b) => a.DebutChapter - b.DebutChapter || a.Name.localeCompare(b.Name));
    }
    if (sort === "members") {
        return [...organizations].sort((a, b) => b.CurrentMemberCount - a.CurrentMemberCount || a.Name.localeCompare(b.Name));
    }
    return organizations;
}

// Image (and each of the other images) reduced for delivery, with the original next to it
function present(organization, width) {
    const withImage = withDeliveryImage(organization, width);
    return { ...withImage, OtherImages: (organization.OtherImages ?? []).map((other) => withDeliveryImage(other, width)) };
}

// Business logic of the crews and organizations
export function createOrganizationsService({ organizationsRepository, imageWidth = 600 }) {
    return {
        async list({ page = 1, perPage = 10, kind, name, status, sort = "name" } = {}) {
            const all = await organizationsRepository.findAll();
            const filtered = filterOrganizations(all, { kind, name, status });
            if (filtered.length === 0) {
                throw httpError(404, "No items found");
            }
            const paged = pagination(sortOrganizations(filtered, sort), page, perPage);
            return {
                organizations: paged.elements.map((organization) => present(organization, imageWidth)),
                totalItems: paged.totalItems,
                pages: paged.pages,
                dataPerPage: paged.elements.length,
                currentPage: paged.currentPage,
            };
        },

        async getById(id) {
            const organization = await organizationsRepository.findById(id);
            if (!organization) {
                throw httpError(404, `organization ${id} not found`);
            }
            return present(organization, imageWidth);
        },
    };
}
