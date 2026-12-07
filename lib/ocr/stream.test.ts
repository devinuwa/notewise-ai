import assert from "node:assert/strict";
import test from "node:test";

import { consumeOcrStream } from "@/lib/ocr/index";

function sse(payload: unknown) {
  return `data: ${JSON.stringify(payload)}\n\n`;
}

function responseFrom(chunks: string[]) {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(body, { headers: { "content-type": "text/event-stream" } });
}

test("a stream that ends with its done event returns the whole reading", async () => {
  const response = responseFrom([
    sse({ text: "Biology Notes - Photosynthesis\n" }),
    sse({ text: "Photosynthesis is the process by which green plants make their own food." }),
    sse({ done: true }),
  ]);
  const text = await consumeOcrStream(response, () => undefined);
  assert.equal(
    text,
    "Biology Notes - Photosynthesis\nPhotosynthesis is the process by which green plants make their own food.",
  );
});

// Regression: a live test saved "Biology Notes - Photosynthesis\nPhotos" as a
// finished reading. The connection had ended early with no done event, and
// the reader handed back the fragment as if it were the whole page.
test("a stream that ends early without a done event is rejected, not saved as a fragment", async () => {
  const response = responseFrom([sse({ text: "Biology Notes - Photosynthesis\n" }), sse({ text: "Photos" })]);
  await assert.rejects(() => consumeOcrStream(response, () => undefined));
});

test("an error event rejects the reading", async () => {
  const response = responseFrom([sse({ text: "Partial" }), sse({ error: "stopped" })]);
  await assert.rejects(() => consumeOcrStream(response, () => undefined));
});

test("streamed pieces are reported as they build up", async () => {
  const seen: string[] = [];
  const response = responseFrom([sse({ text: "First " }), sse({ text: "Second" }), sse({ done: true })]);
  const text = await consumeOcrStream(response, (full) => seen.push(full));
  assert.equal(text, "First Second");
  assert.deepEqual(seen, ["First ", "First Second"]);
});
