import assert from "node:assert/strict";
import test from "node:test";

import { readingProblem, SHORT_READING_WARNING } from "@/lib/ocr/quality";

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
  const page =
    "Photosynthesis is the process by which green plants make their own food. " +
    "It takes place in the chloroplasts of plant cells, using a green pigment called chlorophyll. " +
    "The raw materials are carbon dioxide from the air and water from the soil. " +
    "In the presence of sunlight, these are converted into glucose and oxygen.";
  assert.equal(readingProblem(page), null);
});

test("a long page that continues on the next page is not flagged for missing punctuation", () => {
  const page =
    "Three main factors affect the rate of photosynthesis. First, light intensity: the brighter the light, " +
    "the faster the rate, up to a point. Second, carbon dioxide concentration: more carbon dioxide increases " +
    "the rate. Third, temperature, which is covered on the next page when the enzymes";
  assert.equal(readingProblem(page), null);
});
