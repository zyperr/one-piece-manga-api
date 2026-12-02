import { test } from "node:test";
import assert from "node:assert/strict";
import { reducedCoverUrl, withDeliveryCover } from "../src/utils/coverUrl.js";
import { createChaptersService } from "../src/services/chapters.service.js";
import { createVolumesService } from "../src/services/volumes.service.js";

const ORIGINAL = "https://res.cloudinary.com/demo/image/upload/v1796193142/one-piece-manga-api/volumes/volume-1.png";
const REDUCED = "https://res.cloudinary.com/demo/image/upload/c_limit,w_600,q_auto,f_auto/v1796193142/one-piece-manga-api/volumes/volume-1.png";

test("reducedCoverUrl puts the resize transformation right after /image/upload/", () => {
    assert.equal(reducedCoverUrl(ORIGINAL, 600), REDUCED);
    assert.equal(reducedCoverUrl(ORIGINAL, 300), REDUCED.replace("w_600", "w_300"));
});

test("reducedCoverUrl is idempotent and leaves other urls alone", () => {
    assert.equal(reducedCoverUrl(REDUCED, 600), REDUCED);
    assert.equal(reducedCoverUrl("https://img.example/volume-1.png", 600), "https://img.example/volume-1.png");
    assert.equal(reducedCoverUrl(undefined, 600), undefined);
    assert.equal(reducedCoverUrl(null, 600), null);
});

test("withDeliveryCover keeps the original in CoverOriginal, only for Cloudinary images", () => {
    assert.deepEqual(withDeliveryCover({ Chapter: 1, Cover: ORIGINAL }, 600), { Chapter: 1, Cover: REDUCED, CoverOriginal: ORIGINAL });
    const local = { Chapter: 2, Cover: "/static/imgs/Volume 1.png" };
    assert.deepEqual(withDeliveryCover(local, 600), local);
    const none = { Chapter: 3 };
    assert.deepEqual(withDeliveryCover(none, 600), none);
});

const chapters = [
    { id: "a", Chapter: 1, Volume: 1, Text: "t", Cover: ORIGINAL },
    { id: "b", Chapter: 2, Volume: 1, Text: "t", Cover: ORIGINAL },
    { id: "c", Chapter: 3, Volume: 2, Text: "t" },
];
const repository = {
    findAll: async () => chapters,
    findById: async (id) => chapters.find((c) => c.id === id),
    findByVolume: async (v) => chapters.filter((c) => c.Volume === v),
};
const volumesRepository = {
    findAll: async () => [{ Volume: 1, Chapters: [1, 2] }, { Volume: 2, Chapters: [3] }],
    findByNumber: async (n) => (n === 1 ? { Volume: 1, Chapters: [1, 2] } : undefined),
};

test("the chapters service delivers the reduced cover (list, by volume, by id) without touching the stored data", async () => {
    const service = createChaptersService({ chaptersRepository: repository, imageService: {}, coverWidth: 600 });

    const page = await service.list({ page: 1, perPage: 10 });
    assert.equal(page.chapters[0].Cover, REDUCED);
    assert.equal(page.chapters[0].CoverOriginal, ORIGINAL);
    assert.equal(page.chapters[2].Cover, undefined);

    assert.equal((await service.list({ volume: "Volume_1" })).chapters[1].Cover, REDUCED);
    assert.equal((await service.getById("a")).Cover, REDUCED);
    assert.equal(chapters[0].Cover, ORIGINAL); // the original object is intact
});

test("the volumes service delivers the reduced cover and the original", async () => {
    const service = createVolumesService({ chaptersRepository: repository, volumesRepository, coverWidth: 400 });
    const volume = await service.getByNumber(1);
    assert.equal(volume.Cover, REDUCED.replace("w_600", "w_400"));
    assert.equal(volume.CoverOriginal, ORIGINAL);

    const list = await service.list({ page: 1, perPage: 10 });
    assert.equal(list.volumes[1].Cover, null); // volume 2 has no cover
    assert.equal(list.volumes[1].CoverOriginal, undefined);
});
