import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import { after, test } from "node:test";
import Dexie from "dexie";

import { getDb, type NotePage } from "@/lib/db";
import { batchSiblings, markPageDone, nextBatchPage } from "@/lib/review";
import { collapseDoubledText } from "@/lib/scan/save-batch";

after(async () => {
  await Dexie.delete("notewise");
});

function page(partial: Partial<NotePage> & { id: string }): NotePage {
  return {
    topicId: "topic-1",
    subjectId: "subject-1",
    imageBlob: new Blob(["photo"]),
    rawOcrText: "",
    text: "",
    flaggedWords: [],
    ocrProvider: "gemini",
    status: "needs-review",
    createdAt: 0,
    ...partial,
  };
}

test("batch siblings come back in the order they were added", () => {
  const first = page({ id: "p1", ocrBatchId: "batch-1", createdAt: 200 });
  const second = page({ id: "p2", ocrBatchId: "batch-1", createdAt: 100 });
  const other = page({ id: "p9", ocrBatchId: "batch-2", createdAt: 50 });
  const siblings = batchSiblings([first, second, other], first);
  assert.deepEqual(
    siblings.map((item) => item.id),
    ["p2", "p1"],
  );
});

test("a page with no batch is its own only sibling", () => {
  const lone = page({ id: "solo" });
  assert.deepEqual(batchSiblings([lone], lone), [lone]);
});

// Regression: a two-page PDF batch used to open only page 1 for review, and
// page 2 had no path to the library. Finishing page 1 must lead to page 2.
test("the next batch page is the one after this one that still needs review", () => {
  const first = page({ id: "p1", ocrBatchId: "b", createdAt: 1, status: "digitized" });
  const second = page({ id: "p2", ocrBatchId: "b", createdAt: 2, status: "needs-review" });
  const third = page({ id: "p3", ocrBatchId: "b", createdAt: 3, status: "digitized" });
  assert.equal(nextBatchPage([first, second, third], "p1")?.id, "p2");
  assert.equal(nextBatchPage([first, second, third], "p2"), null);
});

test("a doubled document collapses to one copy", () => {
  const doc =
    "An acid is a substance that produces hydrogen ions when dissolved in water. Acids turn blue litmus paper red.";
  assert.equal(collapseDoubledText(`${doc}\n\n${doc}`), doc);
  assert.equal(collapseDoubledText(doc), doc);
  const varied = `${doc} A base is the opposite of an acid and turns red litmus paper blue again.`;
  assert.equal(collapseDoubledText(varied), varied);
});

test("completing an already saved page again does not save it a second time", async () => {
  const db = getDb();
  await db.notePages.clear();
  await db.notePages.add(
    page({ id: "done-1", text: "Photosynthesis makes food for the plant.", status: "needs-review", createdAt: 1 }),
  );
  const draft = { text: "Photosynthesis makes food for the plant.", flaggedWords: [], flagsFixed: 0 };
  await markPageDone("done-1", draft);
  const once = await db.notePages.get("done-1");
  assert.equal(once?.status, "digitized");
  assert.ok(once?.correctedAt);

  await new Promise((resolve) => setTimeout(resolve, 5));
  await markPageDone("done-1", draft);
  const twice = await db.notePages.get("done-1");
  // Same correctedAt: the second completion stored nothing again.
  assert.equal(twice?.correctedAt, once?.correctedAt);
  assert.equal(await db.notePages.count(), 1);

  // A real edit through the same path still saves.
  await markPageDone("done-1", { ...draft, text: "Photosynthesis makes food for the plant. It needs light." });
  const edited = await db.notePages.get("done-1");
  assert.equal(edited?.text, "Photosynthesis makes food for the plant. It needs light.");
  assert.ok((edited?.correctedAt ?? 0) >= (once?.correctedAt ?? 0));
});
