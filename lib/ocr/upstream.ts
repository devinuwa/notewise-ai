/**
 * Reading one streamed chunk from the handwriting service.
 *
 * A chunk carries the next piece of text, and the final chunk also carries a
 * finish reason. "STOP" is the only reason that means the transcription is
 * complete. Anything else — most importantly "MAX_TOKENS" — means the words
 * were cut off, and a stream that ends without ever giving a reason was cut
 * off too. Callers must treat both as a failed reading, never as a short page.
 */

type GeminiPart = { text?: string; thought?: boolean };
export type GeminiChunk = {
  candidates?: { content?: { parts?: GeminiPart[] }; finishReason?: unknown }[];
};

/** The visible text in one chunk. Thinking parts are not transcription. */
export function textFromGeminiChunk(payload: GeminiChunk): string {
  const parts = payload.candidates?.[0]?.content?.parts ?? [];
  return parts
    .filter((part) => !part.thought)
    .map((part) => part.text ?? "")
    .join("");
}

/** The finish reason in one chunk, or null when this chunk does not end the reply. */
export function finishReasonFromGeminiChunk(payload: GeminiChunk): string | null {
  const reason = payload.candidates?.[0]?.finishReason;
  return typeof reason === "string" && reason ? reason : null;
}

/** True only when the reason says the reply finished on its own. */
export function isCompleteFinish(reason: string | null): boolean {
  return reason === "STOP";
}
