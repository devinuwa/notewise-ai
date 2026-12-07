import assert from "node:assert/strict";
import test from "node:test";

import {
  finishReasonFromGeminiChunk,
  isCompleteFinish,
  textFromGeminiChunk,
  type GeminiChunk,
} from "@/lib/ocr/upstream";

test("chunk text joins visible parts and skips thinking parts", () => {
  const chunk: GeminiChunk = {
    candidates: [
      {
        content: {
          parts: [{ text: "Photosynthesis " }, { text: "is the process", thought: true }, { text: "by which" }],
        },
      },
    ],
  };
  assert.equal(textFromGeminiChunk(chunk), "Photosynthesis by which");
});

test("a chunk with no candidate has no text and no finish reason", () => {
  assert.equal(textFromGeminiChunk({}), "");
  assert.equal(finishReasonFromGeminiChunk({}), null);
});

test("only STOP counts as a finished reply", () => {
  assert.equal(isCompleteFinish("STOP"), true);
  // MAX_TOKENS is how a transcription gets cut off part-way down the page.
  assert.equal(isCompleteFinish("MAX_TOKENS"), false);
  assert.equal(isCompleteFinish("SAFETY"), false);
  // No reason at all means the stream ended before the service finished.
  assert.equal(isCompleteFinish(null), false);
});

test("the finish reason is read from the candidate", () => {
  const chunk: GeminiChunk = { candidates: [{ content: { parts: [{ text: "end." }] }, finishReason: "STOP" }] };
  assert.equal(finishReasonFromGeminiChunk(chunk), "STOP");
});
