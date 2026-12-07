export type SentenceSlice = {
  text: string;
  start: number;
  end: number;
};

const MAX_CHARS = 230;

/** A dot in "3.14", "1." at the start of a line, or "Mr." is not the end of a sentence. */
function dotIsInside(source: string, dot: number) {
  const prev = source[dot - 1] ?? "";
  const next = source[dot + 1] ?? "";
  if (/\d/.test(prev) && /\d/.test(next)) return true;
  // The first dot of "e.g." or "i.e.": a dot between two single letters.
  if (/[A-Za-z]/.test(prev) && /[A-Za-z]/.test(next) && !/[A-Za-z]/.test(source[dot - 2] ?? "")) return true;
  const before = source.slice(0, dot);
  if (/(?:^|\n)\s*\d+$/.test(before)) return true;
  if (/(?:^|\s)(?:Mr|Mrs|Ms|Dr|Prof|St|Jr|Sr|vs|etc|e\.g|i\.e)$/i.test(before)) return true;
  return false;
}

function pushSlice(source: string, start: number, end: number, slices: SentenceSlice[]) {
  const raw = source.slice(start, end);
  const text = raw.trim();
  if (!text) return;
  const lead = raw.indexOf(text);
  slices.push({ text, start: start + lead, end: start + lead + text.length });
}

/** A very long sentence is still one utterance on Android, so it is split at a space. */
function splitLong(slice: SentenceSlice): SentenceSlice[] {
  if (slice.text.length <= MAX_CHARS) return [slice];
  const parts: SentenceSlice[] = [];
  let offset = 0;
  while (offset < slice.text.length) {
    let take = Math.min(MAX_CHARS, slice.text.length - offset);
    if (offset + take < slice.text.length) {
      const chunk = slice.text.slice(offset, offset + take);
      const breakAt = Math.max(chunk.lastIndexOf(", "), chunk.lastIndexOf(" "));
      if (breakAt > 40) take = breakAt + 1;
    }
    const raw = slice.text.slice(offset, offset + take);
    const text = raw.trim();
    if (text) {
      const lead = raw.indexOf(text);
      parts.push({
        text,
        start: slice.start + offset + lead,
        end: slice.start + offset + lead + text.length,
      });
    }
    offset += take;
  }
  return parts;
}

function splitFlowed(flowed: string): SentenceSlice[] {
  const slices: SentenceSlice[] = [];
  let start = 0;
  let index = 0;
  while (index < flowed.length) {
    const char = flowed[index];
    if (char === "\n") {
      pushSlice(flowed, start, index, slices);
      index += 1;
      start = index;
      continue;
    }
    if ((char === "." || char === "!" || char === "?") && !(char === "." && dotIsInside(flowed, index))) {
      let end = index + 1;
      while (end < flowed.length && ".!?".includes(flowed[end] ?? "")) end += 1;
      pushSlice(flowed, start, end, slices);
      index = end;
      start = index;
      continue;
    }
    index += 1;
  }
  pushSlice(flowed, start, flowed.length, slices);
  return slices.flatMap(splitLong);
}

/**
 * OCR text breaks a line every few words, so a newline is not the end of a
 * sentence. Rebuild the reading text first: a single newline becomes a space,
 * a run of spaces becomes one space, and only a blank line stays as a break.
 * `map[i]` is the index in the original text of reading character i, so the
 * slices still point at the right place on the page for highlighting.
 */
function reflow(source: string): { text: string; map: number[] } {
  const chars: string[] = [];
  const map: number[] = [];
  let index = 0;
  while (index < source.length) {
    const char = source[index] ?? "";
    if (!/\s/.test(char)) {
      chars.push(char);
      map.push(index);
      index += 1;
      continue;
    }
    let end = index;
    let newlines = 0;
    let firstNewline = -1;
    while (end < source.length && /\s/.test(source[end] ?? "")) {
      if (source[end] === "\n") {
        newlines += 1;
        if (firstNewline < 0) firstNewline = end;
      }
      end += 1;
    }
    if (newlines >= 2) {
      chars.push("\n");
      map.push(firstNewline);
    } else if (newlines === 1) {
      chars.push(" ");
      map.push(firstNewline);
    } else {
      chars.push(" ");
      map.push(index);
    }
    index = end;
  }
  return { text: chars.join(""), map };
}

export function splitSentences(source: string): SentenceSlice[] {
  const { text: flowed, map } = reflow(source);
  return splitFlowed(flowed).map((slice) => ({
    text: slice.text,
    start: map[slice.start] ?? slice.start,
    end: (map[slice.end - 1] ?? slice.end - 1) + 1,
  }));
}
