/**
 * A second look at a finished reading before it is trusted.
 *
 * A page of notes holds far more than a heading. When a reading comes back
 * with almost nothing in it, or stops in the middle of a thought with no
 * ending punctuation, part of the page is very likely missing — a stream that
 * ended early used to be saved exactly like this. Such a reading is still
 * shown to the student, but it carries a clear warning and is never stored
 * in the reading cache, so trying again really does read the page afresh.
 */

export const SHORT_READING_WARNING =
  "This reading looks too short. Part of the page may be missing. Check it carefully against the photo.";

/** Below this many characters a reading cannot hold a page of notes. */
const MIN_PAGE_CHARS = 50;
/** A reading this short that also stops mid-thought is treated as cut off. */
const CUT_OFF_CHARS = 160;

const ENDING_PUNCTUATION = /[.!?…]["'”’)\]]*$/;

/** The warning to show for a suspicious reading, or null when it looks whole. */
export function readingProblem(text: string): string | null {
  const trimmed = text.trim();
  if (trimmed.length < MIN_PAGE_CHARS) return SHORT_READING_WARNING;
  if (trimmed.length < CUT_OFF_CHARS && !ENDING_PUNCTUATION.test(trimmed)) return SHORT_READING_WARNING;
  return null;
}
