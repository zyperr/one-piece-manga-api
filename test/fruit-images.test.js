import { test } from "node:test";
import assert from "node:assert/strict";
import { processFruitImages, fetchFileInfo, parseFruitImageArgs } from "../src/scripts/fruitImagesCore.js";

const MB = 1024 * 1024;
const jsonResponse = (body) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json; charset=utf-8" } });

// Fake wiki: every requested file exists, 2 MB each, except the ones in `missing`
function wikiFetch({ missing = [], requests = [] } = {}) {
    return async (url) => {
        const titles = new URL(url).searchParams.get("titles").split("|");
        requests.push(titles);
        return jsonResponse({ query: { pages: titles.map((title) => (missing.includes(title)
            ? { title, missing: true }
            : { title, imageinfo: [{ url: `https://wiki.test/${encodeURIComponent(title.slice(5))}`, size: 2 * MB, width: 100, height: 100, mime: "image/png" }] })) } });
    };
}

const documentWith = () => ({
    DevilFruits: [
        { id: "gomu-gomu-no-mi", Name: "Gomu Gomu no Mi", ImageFile: "Gomu.png", FormFiles: [] },
        { id: "ushi-ushi-no-mi-model-giraffe", Name: "Ushi", ImageFile: "Ushi.png", FormFiles: [{ Name: "Beast Form", File: "UshiBeast.png" }] },
        { id: "no-image-no-mi", Name: "No Image", ImageFile: null, FormFiles: [] },
    ],
});

const fakeUpload = (calls) => async (source, options) => {
    calls.push({ source, ...options });
    return { url: `https://res.cloudinary.com/demo/image/upload/v1/${options.folder}/${options.publicId}.png`, publicId: options.publicId };
};

const quiet = { log: () => {}, logError: () => {}, pauseMs: 0, folder: "test/fruits" };

test("parseFruitImageArgs reads the flags", () => {
    assert.deepEqual(parseFruitImageArgs(["--dry-run", "--wiki-urls"]), { dryRun: true, replace: false, wikiUrls: true });
});

test("dry-run adds up the sizes and uploads and saves nothing", async () => {
    const document = documentWith();
    const calls = [];
    let saved = 0;
    const summary = await processFruitImages(document, { ...quiet, dryRun: true, fetchImpl: wikiFetch(), uploadImage: fakeUpload(calls), save: async () => { saved++; } });
    assert.equal(summary.images, 3);
    assert.equal(summary.bytes, 6 * MB);
    assert.equal(summary.withoutImageFile, 1);
    assert.equal(calls.length, 0);
    assert.equal(saved, 0);
    assert.equal(document.DevilFruits[0].Image, undefined);
});

test("a normal run uploads each image and saves Image and Forms", async () => {
    const document = documentWith();
    const calls = [];
    let saved = 0;
    const summary = await processFruitImages(document, { ...quiet, fetchImpl: wikiFetch(), uploadImage: fakeUpload(calls), save: async () => { saved++; } });

    assert.deepEqual(calls.map((c) => c.publicId).sort(), ["gomu-gomu-no-mi", "ushi-ushi-no-mi-model-giraffe", "ushi-ushi-no-mi-model-giraffe-beast-form"]);
    assert.ok(calls.every((c) => c.folder === "test/fruits" && c.overwrite === false && c.source.startsWith("https://wiki.test/")));
    const [gomu, ushi, none] = document.DevilFruits;
    assert.equal(gomu.Image, "https://res.cloudinary.com/demo/image/upload/v1/test/fruits/gomu-gomu-no-mi.png");
    assert.deepEqual(gomu.Forms, []);
    assert.deepEqual(ushi.Forms, [{ Name: "Beast Form", Image: "https://res.cloudinary.com/demo/image/upload/v1/test/fruits/ushi-ushi-no-mi-model-giraffe-beast-form.png" }]);
    assert.equal(none.Image, undefined);
    assert.equal(summary.uploaded, 3);
    assert.deepEqual(summary.failed, []);
    assert.ok(saved >= 1);
});

test("--wiki-urls saves the wiki URLs and uploads nothing", async () => {
    const document = documentWith();
    const calls = [];
    await processFruitImages(document, { ...quiet, wikiUrls: true, fetchImpl: wikiFetch(), uploadImage: fakeUpload(calls) });
    assert.equal(calls.length, 0);
    assert.equal(document.DevilFruits[0].Image, "https://wiki.test/Gomu.png");
    assert.deepEqual(document.DevilFruits[1].Forms, [{ Name: "Beast Form", Image: "https://wiki.test/UshiBeast.png" }]);
});

test("fruits that already have an Image are skipped unless --replace", async () => {
    const document = documentWith();
    document.DevilFruits[0].Image = "https://res.cloudinary.com/demo/image/upload/old.png";
    const calls = [];
    await processFruitImages(document, { ...quiet, fetchImpl: wikiFetch(), uploadImage: fakeUpload(calls) });
    assert.equal(document.DevilFruits[0].Image, "https://res.cloudinary.com/demo/image/upload/old.png");
    assert.ok(!calls.some((c) => c.publicId === "gomu-gomu-no-mi"));

    const replaceCalls = [];
    await processFruitImages(document, { ...quiet, replace: true, fetchImpl: wikiFetch(), uploadImage: fakeUpload(replaceCalls) });
    assert.ok(replaceCalls.some((c) => c.publicId === "gomu-gomu-no-mi" && c.overwrite === true));
    assert.match(document.DevilFruits[0].Image, /gomu-gomu-no-mi\.png$/);
});

test("a fruit whose upload fails keeps no Image and is reported; a missing wiki file is reported", async () => {
    const document = documentWith();
    const upload = async (source, options) => {
        if (options.publicId === "gomu-gomu-no-mi") throw new Error("boom");
        return { url: `https://res.cloudinary.com/demo/image/upload/${options.publicId}.png` };
    };
    const summary = await processFruitImages(document, { ...quiet, fetchImpl: wikiFetch({ missing: ["File:UshiBeast.png"] }), uploadImage: upload });
    assert.deepEqual(summary.failed, ["gomu-gomu-no-mi"]);
    assert.equal(document.DevilFruits[0].Image, undefined);
    assert.deepEqual(document.DevilFruits[1].Forms, []);
    assert.ok(document.DevilFruits[1].Image);
    assert.deepEqual(summary.notFound, ["ushi-ushi-no-mi-model-giraffe: Beast Form"]);
});

test("fetchFileInfo follows normalized titles and splits the requests in groups of 50", async () => {
    const files = Array.from({ length: 120 }, (_, i) => `Fruit_${i}.png`);
    const requests = [];
    const fetchImpl = async (url) => {
        const titles = new URL(url).searchParams.get("titles").split("|");
        requests.push(titles.length);
        return jsonResponse({ query: {
            normalized: titles.map((from) => ({ from, to: from.replace(/_/g, " ") })),
            pages: titles.map((title) => ({ title: title.replace(/_/g, " "), imageinfo: [{ url: "https://wiki.test/x.png", size: 1 }] })),
        } });
    };
    const found = await fetchFileInfo(files, { fetchImpl, pauseMs: 0 });
    assert.deepEqual(requests, [50, 50, 20]);
    assert.equal(found.size, 120);
});

test("fetchFileInfo fails clearly when the API does not answer with JSON", async () => {
    const fetchImpl = async () => new Response("<html></html>", { status: 403, headers: { "content-type": "text/html" } });
    await assert.rejects(fetchFileInfo(["A.png"], { fetchImpl, pauseMs: 0 }), /did not answer with JSON/);
});
