import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeText, matchScore, fuzzyDistance } from "../src/utils/search.js";

test("normalizeText removes accents and punctuation, lowercases and collapses spaces", () => {
    assert.equal(normalizeText("Ōka Shichibukai"), "oka shichibukai");
    assert.equal(normalizeText("Monkey D. Luffy"), "monkey d luffy");
    assert.equal(normalizeText("Mr. 1"), "mr 1");
    assert.equal(normalizeText("  Gum--Gum   Fruit  "), "gum gum fruit");
    assert.equal(normalizeText("麦わらの一味"), "麦わらの一味");
    assert.equal(normalizeText("?!"), "");
    assert.equal(normalizeText(null), "");
});

test("matchScore ranks equal, starts with, word starts with and contains", () => {
    assert.equal(matchScore("ace", "ace"), 0);
    assert.equal(matchScore("ace", "ace of spades"), 1);
    assert.equal(matchScore("ace", "portgas d ace"), 2);
    assert.equal(matchScore("ace", "palace"), 3);
    assert.equal(matchScore("ace", "luffy"), null);
    assert.equal(matchScore("", "luffy"), null);
    assert.equal(matchScore("ace", ""), null);
});

test("fuzzyDistance finds the best window of consecutive words within the allowed distance", () => {
    assert.equal(fuzzyDistance("lufy", "monkey d luffy"), 1);
    assert.equal(fuzzyDistance("zorro", "roronoa zoro"), 1);
    assert.equal(fuzzyDistance("luffy", "monkey d luffy"), 0);
    assert.equal(fuzzyDistance("monkey d lufy", "monkey d luffy"), 1);
    assert.equal(fuzzyDistance("shichibukai", "oka shichibukai"), 0);
    assert.equal(fuzzyDistance("shichbukay", "oka shichibukai"), 2); // 10 characters: up to 2 errors
    assert.equal(fuzzyDistance("shchbukay", "oka shichibukai"), null); // 3 errors
});

test("fuzzyDistance gives nothing for short queries or too many errors", () => {
    assert.equal(fuzzyDistance("aec", "ace"), null);
    assert.equal(fuzzyDistance("luxy", "monkey d luffy"), null);
    assert.equal(fuzzyDistance("lufy", ""), null);
});
