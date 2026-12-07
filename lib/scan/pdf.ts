"use client";

/** Longest side, in pixels, for a rendered PDF page. Big enough for the handwriting reader. */
const RENDER_SIDE = 2000;

let workerReady = false;

async function loadPdfjs() {
  const pdfjs = await import("pdfjs-dist");
  if (!workerReady) {
    // The worker file is the same build as this package, served by the app so the versions match.
    pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
    workerReady = true;
  }
  return pdfjs;
}

function canvasBlob(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob || blob.size === 0) {
          reject(new Error("A PDF page could not be turned into a photo."));
          return;
        }
        resolve(blob);
      },
      "image/jpeg",
      0.92,
    );
  });
}

/**
 * Turn a PDF into one JPEG file per page, so its pages join the batch exactly
 * like photographed pages. Stops at maxPages and reports whether pages were left out.
 */
export async function renderPdfPages(
  file: File,
  maxPages: number,
): Promise<{ files: File[]; totalPages: number; truncated: boolean }> {
  const pdfjs = await loadPdfjs();
  const data = new Uint8Array(await file.arrayBuffer());
  const task = pdfjs.getDocument({ data, disableRange: true });
  let doc: Awaited<typeof task.promise> | null = null;
  try {
    try {
      doc = await task.promise;
    } catch (caught) {
      const name = caught && typeof caught === "object" && "name" in caught ? String(caught.name) : "";
      if (name === "PasswordException") {
        throw new Error("This PDF is locked. Remove the password, or photograph the pages.");
      }
      throw new Error("That file could not be read as a PDF.");
    }

    const totalPages = doc.numPages;
    if (totalPages < 1) throw new Error("This PDF has no pages.");
    const used = Math.min(totalPages, Math.max(0, maxPages));
    const baseName = file.name.replace(/\.pdf$/i, "") || "document";
    const files: File[] = [];
    for (let number = 1; number <= used; number += 1) {
      const page = await doc.getPage(number);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(3, RENDER_SIDE / Math.max(base.width, base.height, 1));
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const context = canvas.getContext("2d");
      if (!context) throw new Error("This browser could not draw a PDF page.");
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: context, viewport }).promise;
      const blob = await canvasBlob(canvas);
      canvas.width = 0;
      canvas.height = 0;
      page.cleanup();
      files.push(new File([blob], `${baseName} page ${number}.jpg`, { type: "image/jpeg" }));
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    }
    return { files, totalPages, truncated: totalPages > used };
  } finally {
    await doc?.cleanup().catch(() => undefined);
    await task.destroy().catch(() => undefined);
  }
}
