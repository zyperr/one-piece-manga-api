// Logic of `pnpm images:organizations`: the generic image processing applied to the crews and organizations
// (other images = e.g. the former Jolly Roger). Own module so the tests run without the cloudinary package.
import { characterSlug } from "../scrap/normalizeCharacters.js";
import { processCollectionImages } from "./collectionImagesCore.js";

// Uploads (or, with wikiUrls, links) the images of `document.Organizations`.
// Mutates the groups (Image, OtherImages); `save(document)` is called every 20 groups and at the end.
export function processOrganizationImages(document, { save = async () => {}, ...options }) {
    return processCollectionImages(document.Organizations ?? [], {
        ...options,
        mainFile: (organization) => organization.ImageFile,
        otherFiles: (organization) => (organization.OtherImageFiles ?? []).map((other) => ({ name: other.Caption, file: other.File })),
        // an image without caption has no slug to name it: use its position
        publicIdFor: (organization, other, index) => (other ? `${organization.id}-${(other.name && characterSlug(other.name)) || `image-${index + 1}`}` : organization.id),
        hasImage: (organization) => Boolean(organization.Image),
        setResult: (organization, { main, others }) => {
            organization.Image = main;
            organization.OtherImages = others.map((other) => ({ Caption: other.name, Image: other.url }));
        },
        noun: "groups",
        alreadyDoneMessage: "Every group with an image already has one",
        save: () => save(document),
    });
}
