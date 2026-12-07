import assert from "node:assert/strict";
import test from "node:test";

import {
  cacheKeyFor,
  isReusableCacheEntry,
  libraryPageWarning,
  readingProblem,
  SHORT_READING_WARNING,
  storedPageWarning,
} from "@/lib/ocr/quality";

const FRAGMENT = "Biology Notes - Photosynthesis\n\nPhotos";
const FULL_PAGE =
  "Photosynthesis is the process by which green plants make their own food. " +
  "It takes place in the chloroplasts of plant cells, using a green pigment called chlorophyll. " +
  "The raw materials are carbon dioxide from the air and water from the soil. " +
  "In the presence of sunlight, these are converted into glucose and oxygen.";

test("the fragment from the live test is flagged as too short", () => {
  // Exactly what the broken build saved as a finished page 1 reading.
  assert.equal(readingProblem("Biology Notes - Photosynthesis\nPhotos"), SHORT_READING_WARNING);
});

test("an empty reading is flagged", () => {
  assert.equal(readingProblem(""), SHORT_READING_WARNING);
  assert.equal(readingProblem("   \n "), SHORT_READING_WARNING);
});

test("a short reading that stops mid-thought is flagged", () => {
  assert.equal(
    readingProblem("Photosynthesis is the process by which green plants make their own"),
    SHORT_READING_WARNING,
  );
});

test("a full page of notes passes", () => {
  assert.equal(readingProblem(FULL_PAGE), null);
});

test("cache keys carry the format version, so pre-fix entries are unreachable", () => {
  const hash = "abc123";
  assert.notEqual(cacheKeyFor(hash), hash);
  assert.equal(cacheKeyFor(hash), cacheKeyFor(hash));
  assert.notEqual(cacheKeyFor("one"), cacheKeyFor("two"));
});

test("a cached fragment is never reused, in either reading mode", () => {
  const entry = { text: FRAGMENT, provider: "gemini" };
  assert.equal(isReusableCacheEntry(entry, "cloud"), false);
  assert.equal(isReusableCacheEntry(entry, "on-device"), false);
});

test("a cached full page is reused, and provider rules still hold", () => {
  assert.equal(isReusableCacheEntry({ text: FULL_PAGE, provider: "gemini" }, "cloud"), true);
  assert.equal(isReusableCacheEntry({ text: FULL_PAGE, provider: "tesseract" }, "on-device"), true);
  // A device reading must not stand in for a cloud reading.
  assert.equal(isReusableCacheEntry({ text: FULL_PAGE, provider: "tesseract" }, "cloud"), false);
  assert.equal(isReusableCacheEntry({ text: "   ", provider: "gemini" }, "cloud"), false);
  assert.equal(isReusableCacheEntry(undefined, "cloud"), false);
});

test("a page stored by the broken build, fragment and all, earns the warning", () => {
  // Exactly the re-test page 1: read long ago, marked ready, no warning on it.
  assert.equal(storedPageWarning({ ocrStatus: "ready", text: FRAGMENT }), SHORT_READING_WARNING);
});

test("stored pages that need no warning are left alone", () => {
  // A whole page.
  assert.equal(storedPageWarning({ ocrStatus: "ready", text: FULL_PAGE }), null);
  // Already carrying a message (a real error, or the warning itself).
  assert.equal(storedPageWarning({ ocrStatus: "ready", ocrError: SHORT_READING_WARNING, text: FRAGMENT }), null);
  assert.equal(storedPageWarning({ ocrStatus: "ready", ocrError: "This page could not be read.", text: "" }), null);
  // Not a finished reading yet.
  assert.equal(storedPageWarning({ ocrStatus: "queued", text: "" }), null);
  assert.equal(storedPageWarning({ ocrStatus: "reading", text: "" }), null);
  assert.equal(storedPageWarning({ ocrStatus: "error", text: "" }), null);
});

test("the library view warns on a stored fragment, whether the warning is stamped on it or not", () => {
  // Saved by the broken build and not yet stamped: the check runs on the spot.
  assert.equal(libraryPageWarning({ ocrStatus: "ready", text: FRAGMENT }), SHORT_READING_WARNING);
  // recoverInterrupted has already stamped the warning onto the page.
  assert.equal(
    libraryPageWarning({ ocrStatus: "ready", ocrError: SHORT_READING_WARNING, text: FRAGMENT }),
    SHORT_READING_WARNING,
  );
  // A fresh suspicious reading carries the warning the same way.
  assert.equal(
    libraryPageWarning({ ocrStatus: "ready", ocrError: SHORT_READING_WARNING, text: FULL_PAGE }),
    SHORT_READING_WARNING,
  );
});

test("the library view stays quiet on a whole page and on unrelated states", () => {
  assert.equal(libraryPageWarning({ ocrStatus: "ready", text: FULL_PAGE }), null);
  // A failed reading has its own message; the library adds no second one.
  assert.equal(
    libraryPageWarning({ ocrStatus: "error", ocrError: "This page could not be read. The photo is still saved.", text: "" }),
    null,
  );
  // Still being read: nothing to warn about yet.
  assert.equal(libraryPageWarning({ ocrStatus: "queued", text: "" }), null);
  assert.equal(libraryPageWarning({ ocrStatus: "reading", text: "" }), null);
});

test("a long page that continues on the next page is not flagged for missing punctuation", () => {
  const page =
    "Three main factors affect the rate of photosynthesis. First, light intensity: the brighter the light, " +
    "the faster the rate, up to a point. Second, carbon dioxide concentration: more carbon dioxide increases " +
    "the rate. Third, temperature, which is covered on the next page when the enzymes";
  assert.equal(readingProblem(page), null);
});
