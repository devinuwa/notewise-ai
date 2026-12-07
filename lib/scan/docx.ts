"use client";

/**
 * Pull the words out of a Word document (.docx) in the browser.
 * The text is used as the note text, so a Word document needs no reading step.
 */
export async function textFromDocx(file: File): Promise<string> {
  const mammoth = await import("mammoth");
  const arrayBuffer = await file.arrayBuffer();
  const result = await mammoth.extractRawText({ arrayBuffer });
  return result.value.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
