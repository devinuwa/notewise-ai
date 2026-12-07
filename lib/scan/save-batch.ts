import { getDb, type NotePage, type Subject, type Topic } from "@/lib/db";
import { newId } from "@/lib/scan/ids";
import { canonicalSubjectName, nextSubjectColour } from "@/lib/scan/subjects";

export type BatchImage = {
  imageBlob: Blob;
  ocrBlob: Blob;
  preprocessMs: number;
};

function sameName(left: string, right: string) {
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}

/**
 * A document whose text is exactly the same content twice, back to back, is a
 * copying accident, not a real document. Collapse it to one copy so the
 * review screen and the library never show the words doubled.
 */
export function collapseDoubledText(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length < 40) return text;
  const halves = Math.floor(trimmed.length / 2);
  for (const split of [halves, halves + 1]) {
    if (split < 20) continue;
    const head = trimmed.slice(0, split).trim();
    const tail = trimmed.slice(split).trim();
    if (head.length >= 20 && head === tail) return head;
  }
  return text;
}

export async function saveScanBatch(input: {
  images: BatchImage[];
  /** Text taken straight from a Word document. It is saved ready to review, with no reading step. */
  texts?: string[];
  subjectName: string;
  topicName: string;
}) {
  const subjectName = canonicalSubjectName(input.subjectName);
  const topicName = input.topicName.trim().replace(/\s+/g, " ");
  if (!subjectName || !topicName) {
    throw new Error("Choose a subject and a topic before reading the handwriting.");
  }
  const texts = (input.texts ?? [])
    .map((text) => collapseDoubledText(text.trim()))
    .filter((text) => text.length > 0);
  if (input.images.length === 0 && texts.length === 0) {
    throw new Error("Add a page before reading the handwriting.");
  }

  const db = getDb();
  const now = Date.now();
  const batchId = newId();
  const pageIds: string[] = [];

  await db.transaction("rw", [db.subjects, db.topics, db.notePages], async () => {
    const subjects = await db.subjects.toArray();
    let subject = subjects.find((item) => sameName(item.name, subjectName));
    if (!subject) {
      subject = {
        id: newId(),
        name: subjectName,
        color: nextSubjectColour(subjects.length),
        createdAt: now,
      };
      await db.subjects.add(subject);
    }

    const topics = await db.topics.where("subjectId").equals(subject.id).toArray();
    let topic = topics.find((item) => sameName(item.name, topicName));
    if (!topic) {
      topic = {
        id: newId(),
        subjectId: subject.id,
        name: topicName,
        createdAt: now,
      };
      await db.topics.add(topic);
    }

    const records: NotePage[] = input.images.map((image, index) => {
      const id = newId();
      pageIds.push(id);
      return {
        id,
        topicId: topic.id,
        subjectId: subject.id,
        imageBlob: image.imageBlob,
        ocrBlob: image.ocrBlob,
        preprocessMs: image.preprocessMs,
        ocrStatus: "queued",
        ocrBatchId: batchId,
        rawOcrText: "",
        text: "",
        flaggedWords: [],
        ocrProvider: "",
        status: "needs-review",
        createdAt: now + index,
      };
    });
    texts.forEach((text, textIndex) => {
      const id = newId();
      pageIds.push(id);
      records.push({
        id,
        topicId: topic.id,
        subjectId: subject.id,
        imageBlob: new Blob(),
        preprocessMs: 0,
        ocrStatus: "ready",
        ocrBatchId: batchId,
        // The document's words live in `text` only. `rawOcrText` is the
        // reader's raw output; a Word document has no reader, and filling
        // both fields with the document is what let screens show it twice.
        rawOcrText: "",
        text,
        flaggedWords: [],
        ocrProvider: "docx-text",
        status: "needs-review",
        createdAt: now + input.images.length + textIndex,
      });
    });
    await db.notePages.bulkAdd(records);
  });

  return { pageIds, batchId, subjectName, topicName };
}

export type { Subject, Topic };
