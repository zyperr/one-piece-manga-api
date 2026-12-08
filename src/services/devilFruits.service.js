import { pagination } from "../utils/pagination.js";
import { httpError } from "../utils/httpError.js";
import { withDeliveryImage } from "../utils/coverUrl.js";

function matchesName(fruit, query) {
    const needle = query.toLowerCase();
    return [fruit.Name, fruit.EnglishName, fruit.JapaneseName, fruit.Meaning].some((value) => value?.toLowerCase().includes(needle));
}

const hasCurrentUser = (fruit) => (fruit.Users ?? []).some((user) => user.Current);

function filterFruits(fruits, { type, subType, name, hasUser }) {
    return fruits.filter((fruit) => {
        if (type && fruit.Type?.toLowerCase() !== type.toLowerCase()) return false;
        if (subType && fruit.SubType?.toLowerCase() !== subType.toLowerCase()) return false;
        if (name && !matchesName(fruit, name)) return false;
        if (hasUser !== undefined && hasCurrentUser(fruit) !== hasUser) return false;
        return true;
    });
}

function sortFruits(fruits, sort) {
    if (sort !== "debut") return fruits;
    return [...fruits].sort((a, b) => a.DebutChapter - b.DebutChapter || a.Name.localeCompare(b.Name));
}

// Image (and the image of each form) reduced for delivery, with the original next to it
function present(fruit, width) {
    const withImage = withDeliveryImage(fruit, width);
    return { ...withImage, Forms: (fruit.Forms ?? []).map((form) => withDeliveryImage(form, width)) };
}

// Business logic of the Devil Fruits
export function createDevilFruitsService({ devilFruitsRepository, imageWidth = 600 }) {
    return {
        async list({ page = 1, perPage = 10, type, subType, name, hasUser, sort = "name" } = {}) {
            const all = await devilFruitsRepository.findAll();
            const filtered = filterFruits(all, { type, subType, name, hasUser });
            if (filtered.length === 0) {
                throw httpError(404, "No items found");
            }
            const paged = pagination(sortFruits(filtered, sort), page, perPage);
            return {
                devilFruits: paged.elements.map((fruit) => present(fruit, imageWidth)),
                totalItems: paged.totalItems,
                pages: paged.pages,
                dataPerPage: paged.elements.length,
                currentPage: paged.currentPage,
            };
        },

        async getById(id) {
            const fruit = await devilFruitsRepository.findById(id);
            if (!fruit) {
                throw httpError(404, `devil fruit ${id} not found`);
            }
            return present(fruit, imageWidth);
        },
    };
}
