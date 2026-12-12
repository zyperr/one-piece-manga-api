import { test } from "node:test";
import assert from "node:assert/strict";
import { processOrganizationImages } from "../src/scripts/images/organizationImagesCore.js";
import { parseImageArgs } from "../src/scripts/images/collectionImagesCore.js";

const MB = 1024 * 1024;
const jsonResponse = (body) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json; charset=utf-8" } });

// Fake wiki: every requested file exists, 2 MB each, except the ones in `missing`
function wikiFetch({ missing = [] } = {}) {
    return async (url) => {
        const titles = new URL(url).searchParams.get("titles").split("|");
        return jsonResponse({ query: { pages: titles.map((title) => (missing.includes(title)
            ? { title, missing: true }
            : { title, imageinfo: [{ url: `https://wiki.test/${encodeURIComponent(title.slice(5))}`, size: 2 * MB, width: 100, height: 100, mime: "image/png" }] })) } });
    };
}

const documentWith = () => ({
    Organizations: [
        { id: "marines", Name: "Marines", ImageFile: "Marines.png", OtherImageFiles: [] },
        { id: "foxy-pirates", Name: "Foxy Pirates", ImageFile: "FoxyCurrent.png", OtherImageFiles: [{ Caption: "Former Jolly Roger", File: "FoxyFormer.png" }] },
        { id: "yes-pirates", Name: "Yes Pirates", ImageFile: null, OtherImageFiles: [] },
    ],
});

const fakeUpload = (calls) => async (source, options) => {
    calls.push({ source, ...options });
    return { url: `https://res.cloudinary.com/demo/image/upload/v1/${options.folder}/${options.publicId}.png`, publicId: options.publicId };
};

const quiet = { log: () => {}, logError: () => {}, pauseMs: 0, folder: "test/organizations" };

test("parseImageArgs reads the flags", () => {
    assert.deepEqual(parseImageArgs(["--replace", "--wiki-urls"]), { dryRun: false, replace: true, wikiUrls: true });
});

test("dry-run adds up the sizes and uploads and saves nothing", async () => {
    const document = documentWith();
    const calls = [];
    let saved = 0;
    const summary = await processOrganizationImages(document, { ...quiet, dryRun: true, fetchImpl: wikiFetch(), uploadImage: fakeUpload(calls), save: async () => { saved++; } });
    assert.equal(summary.images, 3);
    assert.equal(summary.bytes, 6 * MB);
    assert.equal(summary.withoutImageFile, 1);
    assert.equal(calls.length, 0);
    assert.equal(saved, 0);
    assert.equal(document.Organizations[0].Image, undefined);
});

test("a normal run uploads each image and saves Image and OtherImages", async () => {
    const document = documentWith();
    const calls = [];
    const saves = [];
    const summary = await processOrganizationImages(document, { ...quiet, fetchImpl: wikiFetch(), uploadImage: fakeUpload(calls), save: async (doc) => { saves.push(doc); } });

    assert.deepEqual(calls.map((c) => c.publicId).sort(), ["foxy-pirates", "foxy-pirates-former-jolly-roger", "marines"]);
    assert.ok(calls.every((c) => c.folder === "test/organizations" && c.overwrite === false && c.source.startsWith("https://wiki.test/")));
    const [marines, foxy, none] = document.Organizations;
    assert.equal(marines.Image, "https://res.cloudinary.com/demo/image/upload/v1/test/organizations/marines.png");
    assert.deepEqual(marines.OtherImages, []);
    assert.deepEqual(foxy.OtherImages, [{ Caption: "Former Jolly Roger", Image: "https://res.cloudinary.com/demo/image/upload/v1/test/organizations/foxy-pirates-former-jolly-roger.png" }]);
    assert.equal(none.Image, undefined);
    assert.equal(summary.uploaded, 3);
    assert.deepEqual(summary.failed, []);
    assert.ok(saves.length >= 1 && saves.every((doc) => doc === document));
});

test("an other image without caption is named by its position", async () => {
    const document = { Organizations: [{ id: "g", ImageFile: "G.png", OtherImageFiles: [{ Caption: null, File: "G2.png" }] }] };
    const calls = [];
    await processOrganizationImages(document, { ...quiet, fetchImpl: wikiFetch(), uploadImage: fakeUpload(calls) });
    assert.deepEqual(calls.map((c) => c.publicId).sort(), ["g", "g-image-1"]);
    assert.equal(document.Organizations[0].OtherImages[0].Caption, null);
});

test("--wiki-urls saves the wiki URLs and uploads nothing", async () => {
    const document = documentWith();
    const calls = [];
    await processOrganizationImages(document, { ...quiet, wikiUrls: true, fetchImpl: wikiFetch(), uploadImage: fakeUpload(calls) });
    assert.equal(calls.length, 0);
    assert.equal(document.Organizations[0].Image, "https://wiki.test/Marines.png");
    assert.deepEqual(document.Organizations[1].OtherImages, [{ Caption: "Former Jolly Roger", Image: "https://wiki.test/FoxyFormer.png" }]);
});

test("groups that already have an Image are skipped unless --replace", async () => {
    const document = documentWith();
    document.Organizations[0].Image = "https://res.cloudinary.com/demo/image/upload/old.png";
    const calls = [];
    await processOrganizationImages(document, { ...quiet, fetchImpl: wikiFetch(), uploadImage: fakeUpload(calls) });
    assert.equal(document.Organizations[0].Image, "https://res.cloudinary.com/demo/image/upload/old.png");
    assert.ok(!calls.some((c) => c.publicId === "marines"));

    const replaceCalls = [];
    await processOrganizationImages(document, { ...quiet, replace: true, fetchImpl: wikiFetch(), uploadImage: fakeUpload(replaceCalls) });
    assert.ok(replaceCalls.some((c) => c.publicId === "marines" && c.overwrite === true));
    assert.match(document.Organizations[0].Image, /marines\.png$/);
});

test("a group with ImageFile null is skipped and never asked to the wiki", async () => {
    const document = { Organizations: [{ id: "yes-pirates", ImageFile: null, OtherImageFiles: [] }] };
    let requests = 0;
    const fetchImpl = async (...args) => { requests++; return wikiFetch()(...args); };
    const calls = [];
    const logs = [];
    const summary = await processOrganizationImages(document, { ...quiet, log: (m) => logs.push(m), fetchImpl, uploadImage: fakeUpload(calls) });
    assert.equal(requests, 0);
    assert.equal(calls.length, 0);
    assert.equal(summary.withoutImageFile, 1);
    assert.equal(document.Organizations[0].Image, undefined);
    assert.deepEqual(logs, ["Every group with an image already has one"]);
});

test("a failed upload keeps no Image and is reported; a missing wiki file is reported", async () => {
    const document = documentWith();
    const upload = async (source, options) => {
        if (options.publicId === "marines") throw new Error("boom");
        return { url: `https://res.cloudinary.com/demo/image/upload/${options.publicId}.png` };
    };
    const summary = await processOrganizationImages(document, { ...quiet, fetchImpl: wikiFetch({ missing: ["File:FoxyFormer.png"] }), uploadImage: upload });
    assert.deepEqual(summary.failed, ["marines"]);
    assert.equal(document.Organizations[0].Image, undefined);
    assert.deepEqual(document.Organizations[1].OtherImages, []);
    assert.ok(document.Organizations[1].Image);
    assert.deepEqual(summary.notFound, ["foxy-pirates: Former Jolly Roger"]);
});
