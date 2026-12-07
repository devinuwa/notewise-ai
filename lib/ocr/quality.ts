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

/**
 * The reading cache is keyed by image hash, but entries written by the
 * broken build — which accepted cut-off streams as finished readings — sit
 * under the bare hash. Some of those fragments are long enough, and end
 * neatly enough, that no text check can spot them. Prefixing the key with a
 * format version makes every entry from before the fix unreachable, so each
 * page is read once more by the fixed reader and only then cached again.
 * Bump the version if the reading pipeline ever changes this way again.
 */
const CACHE_KEY_VERSION = "v2";

export function cacheKeyFor(hash: string): string {
  return `${CACHE_KEY_VERSION}:${hash}`;
}

/**
 * Whether a cached reading may stand in for reading the page again. The
 * text check is the second line of defence: cacheKeyFor already keeps out
 * everything written before the fix, and this keeps out anything that still
 * looks cut short, whichever build wrote it.
 */
export function isReusableCacheEntry(
  entry: { text: string; provider: string } | undefined,
  mode: "cloud" | "on-device",
): boolean {
  if (!entry) return false;
  if (mode === "cloud" && entry.provider !== "gemini") return false;
  if (!entry.text.trim()) return false;
  return !readingProblem(entry.text);
}

/**
 * The warning a page already saved on this device should carry, or null.
 * Pages read by the broken build were stored with their fragment and no
 * warning at all, and nothing looked at them again — they simply sat in the
 * library as finished pages. Checking stored pages when the app opens gives
 * those pages the same warning a fresh suspicious reading gets, so the
 * student can see the page may be incomplete and read it again.
 */
export function storedPageWarning(page: { ocrStatus?: string; ocrError?: string; text: string }): string | null {
  if (page.ocrStatus !== "ready") return null;
  if (page.ocrError) return null;
  return readingProblem(page.text);
}

/**
 * The warning the library's page view shows for a saved page, or null.
 * The library is where a finished page is actually read, yet it never
 * looked at the warning the rest of the app had already worked out — so a
 * page saved by the broken build sat there looking clean. The warning can
 * already be on the page: a fresh suspicious reading carries it, and
 * recoverInterrupted stamps it onto stored pages when the app opens. A
 * page can also be opened before either has happened, so the stored-page
 * check runs here too. Either way it is the one warning from
 * readingProblem; the library does not judge the text by a second rule.
 */
export function libraryPageWarning(page: { ocrStatus?: string; ocrError?: string; text: string }): string | null {
  if (page.ocrError === SHORT_READING_WARNING) return SHORT_READING_WARNING;
  return storedPageWarning(page);
}
