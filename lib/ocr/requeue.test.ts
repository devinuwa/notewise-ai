/**
 * The library's "read this page again" sends a saved page back through the
 * one re-read path: queued afresh, its old warning cleared, ready for the
 * queue to replace the saved reading in place.
 * Run: npm test
 */
import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import { after, test } from "node:test";
import Dexie from "dexie";

import { getDb, type NotePage } from "@/lib/db";
import { SHORT_READING_WARNING } from "@/lib/ocr/quality";
import { requeuePageForReading } from "@/lib/ocr/queue";

after(async () => {
  getDb().close();
  await Dexie.delete("notewise");
});

test("reading a saved page again queues it and clears its warning", async () => {
  const db = getDb();
  const page: NotePage = {
    id: "page-reread",
    topicId: "topic-1",
    subjectId: "subject-1",
    imageBlob: new Blob(["x"], { type: "image/jpeg" }),
    rawOcrText: "Biology Notes - Photosynthesis\nPhotos",
    text: "Biology Notes - Photosynthesis\nPhotos",
    flaggedWords: [],
    ocrProvider: "gemini",
    status: "digitized",
    createdAt: 1,
    ocrStatus: "ready",
    ocrError: SHORT_READING_WARNING,
  };
  await db.notePages.put(page);

  await requeuePageForReading(page.id);
  // Let the kicked queue take its look. With no reading choice saved on
  // this device it stops at the gate, so the page stays queued for it.
  await new Promise((resolve) => setTimeout(resolve, 50));

  const stored = await db.notePages.get(page.id);
  assert.equal(stored?.ocrStatus, "queued");
  assert.equal(stored?.ocrError, "");
  // The old reading stays on the page until the new one replaces it.
  assert.equal(stored?.text, page.text);
});
