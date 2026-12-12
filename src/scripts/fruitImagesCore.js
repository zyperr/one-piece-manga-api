// Logic of `pnpm images:fruits`: the generic image processing applied to the Devil Fruits (forms = other images).
// Kept as its own module so the tests run without importing the cloudinary package.
import { characterSlug } from "./scrap/normalizeCharacters.js";
import { processCollectionImages, fetchFileInfo, parseImageArgs } from "./images/collectionImagesCore.js";

export { fetchFileInfo };
export const parseFruitImageArgs = parseImageArgs;

// Uploads (or, with wikiUrls, links) the images of the fruits of `document.DevilFruits`.
// Mutates the fruits (Image, Forms); `save(document)` is called every 20 fruits and at the end.
export function processFruitImages(document, { save = async () => {}, ...options }) {
    return processCollectionImages(document.DevilFruits ?? [], {
        ...options,
        mainFile: (fruit) => fruit.ImageFile,
        otherFiles: (fruit) => (fruit.FormFiles ?? []).map((form) => ({ name: form.Name, file: form.File })),
        publicIdFor: (fruit, form) => (form ? `${fruit.id}-${characterSlug(form.name)}` : fruit.id),
        hasImage: (fruit) => Boolean(fruit.Image),
        setResult: (fruit, { main, others }) => {
            fruit.Image = main;
            fruit.Forms = others.map((form) => ({ Name: form.name, Image: form.url }));
        },
        noun: "fruits",
        alreadyDoneMessage: "Every Devil Fruit with an image already has one",
        save: () => save(document),
    });
}
