import assert from "node:assert/strict";
import test from "node:test";
import { splitSentences } from "@/lib/listen/sentences";

/** The page text a slice points at, folded the way the reader folds it. */
function pointedAt(source: string, slice: { start: number; end: number }) {
  return source.slice(slice.start, slice.end).replace(/\s+/g, " ").trim();
}

test("single line breaks inside a paragraph join into one flowing sentence", () => {
  const source = "Photosynthesis is the process\nby which green plants\nmake their own food. It needs sunlight.";
  const slices = splitSentences(source);
  assert.equal(slices.length, 2);
  assert.equal(slices[0]?.text, "Photosynthesis is the process by which green plants make their own food.");
  assert.equal(slices[1]?.text, "It needs sunlight.");
  for (const slice of slices) assert.equal(pointedAt(source, slice), slice.text);
});

test("a blank line still breaks the reading into separate parts", () => {
  const source = "First part of the note\nends here.\n\nSecond part\nstarts now.";
  const slices = splitSentences(source);
  assert.deepEqual(
    slices.map((slice) => slice.text),
    ["First part of the note ends here.", "Second part starts now."],
  );
  for (const slice of slices) assert.equal(pointedAt(source, slice), slice.text);
});

test("decimals and abbreviations do not split a sentence", () => {
  const source = "The value is 3.14 exactly. Dr. Bello said so, e.g. in class. Done.";
  const slices = splitSentences(source);
  assert.deepEqual(
    slices.map((slice) => slice.text),
    ["The value is 3.14 exactly.", "Dr. Bello said so, e.g. in class.", "Done."],
  );
});

test("a long sentence is split at spaces into parts no longer than the cap", () => {
  const sentence = Array.from({ length: 60 }, (_, index) => `word${index}`).join(" ") + ".";
  const slices = splitSentences(sentence);
  assert.ok(slices.length > 1);
  for (const slice of slices) {
    assert.ok(slice.text.length <= 230, `slice too long: ${slice.text.length}`);
    assert.equal(pointedAt(sentence, slice), slice.text);
  }
  assert.equal(slices.map((slice) => slice.text).join(" "), sentence);
});

test("slice offsets cover the original words, newlines included", () => {
  const source = "Line one of the page\nline two of the page\nline three ends it.";
  const slices = splitSentences(source);
  assert.equal(slices.length, 1);
  assert.equal(slices[0]?.start, 0);
  assert.equal(slices[0]?.end, source.length);
  assert.equal(slices[0]?.text, "Line one of the page line two of the page line three ends it.");
});
