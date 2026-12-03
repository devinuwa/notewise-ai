import assert from "node:assert/strict";
import test, { after } from "node:test";

import { openGeminiContent, type GeminiSetup } from "./adapter";

// Some tests here wait on AbortSignal.timeout, whose timer does not keep the
// Node.js event loop alive on its own under Node 20. In a clean CI process
// nothing else holds the loop open, so the runner cancels those tests as
// "pending" even though nothing failed. Keep the loop alive until every
// test in this file has finished.
const keepAlive = setInterval(() => undefined, 250);
after(() => clearInterval(keepAlive));

const setup: GeminiSetup = { apiKey: "test-key", model: "gemini-old-model" };

type Call = { url: string; body: Record<string, unknown> };

function stubFetch(handler: (call: Call, index: number) => Response) {
  const calls: Call[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const call: Call = {
      url: String(url),
      body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>,
    };
    calls.push(call);
    return handler(call, calls.length - 1);
  }) as typeof fetch;
  return {
    calls,
    restore() {
      globalThis.fetch = original;
    },
  };
}

function reply(status: number) {
  return new Response(status === 200 ? "{}" : "error", { status });
}

test("a deadline stops the cascade instead of letting hung models run past it", async () => {
  const calls: string[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    calls.push(String(url));
    // A hung model: never answers until the attempt's own signal aborts it.
    return await new Promise<Response>((_resolve, reject) => {
      const signal = init?.signal;
      if (!signal) return;
      if (signal.aborted) {
        reject(new Error("aborted"));
        return;
      }
      signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    });
  }) as typeof fetch;
  try {
    const started = Date.now();
    const response = await openGeminiContent(setup, { contents: [] }, undefined, 300);
    const elapsed = Date.now() - started;
    assert.equal(response.status, 502);
    assert.ok(elapsed < 3_000, `cascade should stop near the deadline, took ${elapsed}ms`);
    assert.equal(calls.length, 1, "only the first model should be tried before the deadline stops the cascade");
  } finally {
    globalThis.fetch = original;
  }
});

test("a retired configured model falls back to a current model", async () => {
  const stub = stubFetch((call) => (call.url.includes("gemini-old-model") ? reply(404) : reply(200)));
  try {
    const response = await openGeminiContent(setup, { contents: [] });
    assert.equal(response.ok, true);
    assert.equal(stub.calls.length, 2);
    assert.match(stub.calls[1].url, /gemini-3\.5-flash-lite/);
  } finally {
    stub.restore();
  }
});

test("a 400 with thinkingConfig retries the same model without it", async () => {
  const stub = stubFetch((call) => {
    const config = call.body.generationConfig as Record<string, unknown> | undefined;
    return config && "thinkingConfig" in config ? reply(400) : reply(200);
  });
  try {
    const response = await openGeminiContent(setup, {
      contents: [],
      generationConfig: { temperature: 0, thinkingConfig: { thinkingLevel: "MINIMAL" } },
    });
    assert.equal(response.ok, true);
    assert.equal(stub.calls.length, 2);
    assert.match(stub.calls[1].url, /gemini-old-model/);
    const config = stub.calls[1].body.generationConfig as Record<string, unknown>;
    assert.equal("thinkingConfig" in config, false);
  } finally {
    stub.restore();
  }
});

test("an overloaded configured model falls back to the next model", async () => {
  const stub = stubFetch((call) => (call.url.includes("gemini-old-model") ? reply(503) : reply(200)));
  try {
    const response = await openGeminiContent(setup, { contents: [] });
    assert.equal(response.ok, true);
    assert.equal(stub.calls.length, 2);
    assert.match(stub.calls[1].url, /gemini-3\.5-flash-lite/);
  } finally {
    stub.restore();
  }
});

test("a network error on the configured model falls back, and total failure returns 502 instead of throwing", async () => {
  const stub = stubFetch((call) => {
    if (call.url.includes("gemini-old-model")) throw new Error("socket hang up");
    return reply(200);
  });
  try {
    const response = await openGeminiContent(setup, { contents: [] });
    assert.equal(response.ok, true);
    assert.equal(stub.calls.length, 2);
  } finally {
    stub.restore();
  }

  const dead = stubFetch(() => {
    throw new Error("socket hang up");
  });
  try {
    const response = await openGeminiContent(setup, { contents: [] });
    assert.equal(response.status, 502);
  } finally {
    dead.restore();
  }
});

test("a 403 is returned at once, without trying other models", async () => {
  const stub = stubFetch(() => reply(403));
  try {
    const response = await openGeminiContent(setup, { contents: [] });
    assert.equal(response.status, 403);
    assert.equal(stub.calls.length, 1);
  } finally {
    stub.restore();
  }
});
