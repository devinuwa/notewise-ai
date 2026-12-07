"use client";

import { useRef, useState, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { PixelLoader } from "@/components/ui/PixelLoader";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { BatchStrip } from "@/components/scan/BatchStrip";
import { PlaceStep } from "@/components/scan/PlaceStep";
import { PAGE_LIMIT, type CropJob, type DraftPage } from "@/components/scan/types";
import { useLiveCameraAvailable } from "@/components/scan/useLiveCameraAvailable";
import { isNotebookError, useNotebook } from "@/lib/use-notebook";
import { newId } from "@/lib/scan/ids";
import type { PreparedPage } from "@/lib/scan/prepare-image";
import { prepareFullPage, workingPhoto } from "@/lib/scan/prepare-image";
import { renderPdfPages } from "@/lib/scan/pdf";
import { textFromDocx } from "@/lib/scan/docx";
import { OcrConsentDialog } from "@/components/scan/OcrConsentDialog";
import { getDb } from "@/lib/db";
import { shownPages } from "@/lib/demo";
import { saveReadingChoice } from "@/lib/notebook";
import { OFFLINE_CLOUD_OCR, onlineServerSnapshot, onlineSnapshot, subscribeOnline } from "@/lib/offline";
import { kickOcrQueue, requeuePageForReading } from "@/lib/ocr/queue";
import { saveScanBatch } from "@/lib/scan/save-batch";

// The live camera and the crop editor (which carries react-easy-crop)
// only appear after the student chooses to scan live or to crop a page,
// so they load on demand instead of in the scan route's first-load bundle.
const LiveCamera = dynamic(() => import("@/components/scan/LiveCamera").then((mod) => mod.LiveCamera));
const CropEditor = dynamic(() => import("@/components/scan/CropEditor").then((mod) => mod.CropEditor));

type Step = "capture" | "place" | "consent";

type CropQueue = {
  active: CropJob | null;
  pending: CropJob[];
};

function isImage(file: File) {
  if (file.type.startsWith("image/")) return true;
  return /\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i.test(file.name);
}

function isPdf(file: File) {
  return file.type === "application/pdf" || /\.pdf$/i.test(file.name);
}

function isDocx(file: File) {
  return (
    file.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    /\.docx$/i.test(file.name)
  );
}

/** A Word document in the batch. Its text is already known, so it needs no reading step. */
type DocPage = {
  id: string;
  name: string;
  text: string;
};

function revokePage(page: DraftPage) {
  URL.revokeObjectURL(page.sourceUrl);
  URL.revokeObjectURL(page.previewUrl);
}

export function ScanScreen() {
  const notebook = useNotebook();
  const online = useSyncExternalStore(subscribeOnline, onlineSnapshot, onlineServerSnapshot);
  const router = useRouter();
  const liveCamera = useLiveCameraAvailable();
  const cameraInput = useRef<HTMLInputElement>(null);
  const galleryInput = useRef<HTMLInputElement>(null);
  const retakeId = useRef<string | null>(null);
  const [pages, setPages] = useState<DraftPage[]>([]);
  const [docPages, setDocPages] = useState<DocPage[]>([]);
  const [cropQueue, setCropQueue] = useState<CropQueue>({ active: null, pending: [] });
  const [cameraOpen, setCameraOpen] = useState(false);
  const [step, setStep] = useState<Step>("capture");
  // The batch size as it was when the place step opened. Saving clears the
  // batch before the next screen arrives, and the place step must not
  // re-render with the cleared count and announce "0 pages will be saved".
  const [placeCount, setPlaceCount] = useState(0);
  const [notice, setNotice] = useState("");
  const [saveError, setSaveError] = useState("");
  const [place, setPlace] = useState<{ subject: string; topic: string } | null>(null);
  const saving = useRef(false);

  function reservedNewPages(queue: CropQueue) {
    const activeNew = queue.active && !queue.active.replaceId ? 1 : 0;
    return activeNew + queue.pending.filter((job) => !job.replaceId).length;
  }

  function pushJobs(jobs: CropJob[]) {
    setCropQueue((current) => {
      if (!current.active && jobs.length > 0) {
        const [active, ...rest] = jobs;
        return { active, pending: [...current.pending, ...rest] };
      }
      return { ...current, pending: [...current.pending, ...jobs] };
    });
  }

  function advanceCrop(current: CropQueue) {
    const [active, ...pending] = current.pending;
    return { active: active ?? null, pending };
  }

  /** Prepare one photo full frame, exactly as it was taken. Cropping is a separate, chosen step. */
  async function prepareDraft(file: File, id: string): Promise<DraftPage> {
    const working = await workingPhoto(file);
    try {
      const prepared = await prepareFullPage(working.url);
      return {
        id,
        sourceUrl: working.url,
        sourceBlob: working.blob,
        cropBlob: prepared.cropBlob,
        imageBlob: prepared.imageBlob,
        ocrBlob: prepared.ocrBlob,
        preprocessMs: prepared.preprocessMs,
        previewUrl: URL.createObjectURL(prepared.imageBlob),
      };
    } catch (caught) {
      URL.revokeObjectURL(working.url);
      throw caught;
    }
  }

  async function addFiles(files: File[], replaceId?: string) {
    if (replaceId) {
      // Retaking one page: a single photo, used as it was taken.
      const file = files[0];
      if (!file || !isImage(file)) {
        setNotice("NoteWise could not use that file. Choose a photo.");
        return;
      }
      try {
        const draft = await prepareDraft(file, replaceId);
        setPages((current) =>
          current.map((page) => {
            if (page.id !== replaceId) return page;
            revokePage(page);
            return draft;
          }),
        );
        setNotice("");
      } catch (caught) {
        setNotice(caught instanceof Error ? caught.message : "NoteWise could not open that photo.");
      }
      return;
    }

    let room = PAGE_LIMIT - pages.length - docPages.length - reservedNewPages(cropQueue);
    if (files.length > 0 && room <= 0) {
      setNotice("This batch already has 20 pages. Delete one to add another.");
      return;
    }

    const drafts: DraftPage[] = [];
    const docs: DocPage[] = [];
    const notes: string[] = [];
    let usedFile = false;
    try {
      for (const file of files) {
        if (isImage(file)) {
          if (room <= 0) {
            notes.push("This batch holds 20 pages. The extra files were left out.");
            break;
          }
          drafts.push(await prepareDraft(file, newId()));
          room -= 1;
          usedFile = true;
        } else if (isPdf(file)) {
          if (room <= 0) {
            notes.push("This batch holds 20 pages. The extra files were left out.");
            break;
          }
          setNotice("Opening the PDF…");
          const rendered = await renderPdfPages(file, room);
          for (const pageFile of rendered.files) {
            drafts.push(await prepareDraft(pageFile, newId()));
          }
          room -= rendered.files.length;
          usedFile = true;
          if (rendered.truncated) {
            notes.push(
              rendered.files.length > 0
                ? `This batch holds 20 pages. Only the first ${rendered.files.length} pages of that PDF were added.`
                : "This batch is full, so that PDF was left out.",
            );
          }
        } else if (isDocx(file)) {
          if (room <= 0) {
            notes.push("This batch holds 20 pages. The extra files were left out.");
            break;
          }
          setNotice("Opening the Word document…");
          const text = await textFromDocx(file);
          if (!text) {
            notes.push(`"${file.name}" has no words NoteWise could take out. It was left out.`);
            continue;
          }
          docs.push({ id: newId(), name: file.name, text });
          room -= 1;
          usedFile = true;
        } else {
          notes.push("NoteWise could not use one of those files. Add photos, a PDF, or a Word document.");
        }
      }
    } catch (caught) {
      drafts.forEach(revokePage);
      setNotice(caught instanceof Error ? caught.message : "NoteWise could not open that file.");
      return;
    }

    if (drafts.length > 0) setPages((current) => [...current, ...drafts]);
    if (docs.length > 0) setDocPages((current) => [...current, ...docs]);
    if (notes.length > 0) {
      setNotice(notes[0]);
    } else if (usedFile) {
      setNotice("");
    }
  }

  function onInput(event: React.ChangeEvent<HTMLInputElement>, replace: boolean) {
    const files = [...(event.target.files ?? [])];
    event.target.value = "";
    const replacing = replace ? retakeId.current : null;
    retakeId.current = null;
    void addFiles(files, replacing ?? undefined);
  }

  function onCropConfirm(prepared: PreparedPage) {
    const job = cropQueue.active;
    if (!job) return;
    const previewUrl = URL.createObjectURL(prepared.imageBlob);
    const nextPage: DraftPage = {
      id: job.replaceId ?? job.id,
      sourceUrl: job.sourceUrl,
      sourceBlob: job.sourceBlob,
      cropBlob: prepared.cropBlob,
      imageBlob: prepared.imageBlob,
      ocrBlob: prepared.ocrBlob,
      preprocessMs: prepared.preprocessMs,
      previewUrl,
    };
    setPages((current) => {
      if (!job.replaceId) return [...current, nextPage];
      return current.map((page) => {
        if (page.id !== job.replaceId) return page;
        URL.revokeObjectURL(page.previewUrl);
        if (page.sourceUrl !== nextPage.sourceUrl) URL.revokeObjectURL(page.sourceUrl);
        return nextPage;
      });
    });
    setCropQueue((current) => advanceCrop(current));
  }

  function onCropCancel() {
    const job = cropQueue.active;
    if (job?.ownsSource) URL.revokeObjectURL(job.sourceUrl);
    setCropQueue((current) => advanceCrop(current));
  }

  async function saveAndOpen(subjectName: string, topicName: string) {
    if (saving.current) return;
    saving.current = true;
    setSaveError("");
    try {
      const saved = await saveScanBatch({
        images: pages.map((page) => ({
          imageBlob: page.imageBlob,
          ocrBlob: page.ocrBlob,
          preprocessMs: page.preprocessMs,
        })),
        texts: docPages.map((doc) => doc.text),
        subjectName,
        topicName,
      });
      const firstId = saved.pageIds[0];
      setPages((current) => {
        current.forEach(revokePage);
        return [];
      });
      setDocPages([]);
      kickOcrQueue();
      if (firstId) router.push(`/review/${firstId}`);
    } catch (caught) {
      setSaveError(caught instanceof Error ? caught.message : "The pages could not be saved on this device.");
      setStep("place");
    } finally {
      saving.current = false;
    }
  }

  async function readHandwriting(subjectName: string, topicName: string) {
    setSaveError("");
    // Word documents arrive with their text already taken out. Nothing to read, no choice to make.
    if (pages.length === 0 && docPages.length > 0) {
      await saveAndOpen(subjectName, topicName);
      return;
    }
    try {
      const settings = await getDb().settings.get("local");
      const wantsCloud = (settings?.ocrMode ?? "cloud") === "cloud";
      // Offline: cloud OCR cannot run — switch to on-device for this batch.
      if (wantsCloud && !online) {
        await saveReadingChoice({ aiConsent: settings?.aiConsent ?? false, ocrMode: "on-device" });
        setSaveError(OFFLINE_CLOUD_OCR);
        await saveAndOpen(subjectName, topicName);
        return;
      }
      if (wantsCloud && !settings?.aiConsent) {
        setPlace({ subject: subjectName, topic: topicName });
        setStep("consent");
        return;
      }
      await saveAndOpen(subjectName, topicName);
    } catch (caught) {
      setSaveError(caught instanceof Error ? caught.message : "The pages could not be saved on this device.");
      setStep("place");
    }
  }

  async function chooseCloud() {
    if (!online) {
      setSaveError(OFFLINE_CLOUD_OCR);
      await chooseDevice();
      return;
    }
    await saveReadingChoice({ aiConsent: true, ocrMode: "cloud" });
    if (!place) return;
    await saveAndOpen(place.subject, place.topic);
  }

  async function chooseDevice() {
    await saveReadingChoice({ aiConsent: false, ocrMode: "on-device" });
    if (!place) return;
    await saveAndOpen(place.subject, place.topic);
  }

  async function retryStored(id: string) {
    await requeuePageForReading(id);
    router.push(`/review/${id}`);
  }

  const subjects = notebook && !isNotebookError(notebook) ? notebook.subjects : [];
  const topics = notebook && !isNotebookError(notebook) ? notebook.topics : [];
  const failedStored =
    notebook && !isNotebookError(notebook)
      ? shownPages(notebook.pages).filter((page) => page.ocrStatus === "error")
      : [];

  return (
    <main className="nw-page mx-auto w-full max-w-[1200px]">
      {step === "capture" ? (
        <>
          <p className="nw-mono text-[12px] text-muted">Scan</p>
          <div className="mt-3">
            <SectionHeading before="Point the camera at a" highlight="page" />
          </div>
          <p className="mt-4 max-w-xl text-lg text-ink">
            Add photos, a PDF, or a Word document, then choose where it belongs. Each page is used exactly as it
            is — crop one only if you want to, with the Crop button under the page. Everything is stored on this
            device. Cloud reading sends photos to Google AI Studio after you agree. On-device reading stays on
            this phone and is less accurate.
          </p>
          <div className="mt-8 flex max-w-md flex-col gap-3">
            <Button
              type="button"
              className="min-h-16 w-full"
              onClick={() => {
                retakeId.current = null;
                cameraInput.current?.click();
              }}
            >
              Take photo
            </Button>
            <Button type="button" variant="secondary" className="w-full" onClick={() => galleryInput.current?.click()}>
              Add photos, a PDF, or a Word document
            </Button>
            {liveCamera ? (
              <Button type="button" variant="secondary" className="w-full" onClick={() => setCameraOpen(true)}>
                Live camera
              </Button>
            ) : null}
          </div>
          <input
            ref={cameraInput}
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(event) => onInput(event, true)}
          />
          <input
            ref={galleryInput}
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            type="file"
            accept="image/*,application/pdf,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            multiple
            onChange={(event) => onInput(event, false)}
          />
          {notice ? (
            <p className="mt-4 max-w-xl border-2 border-ink bg-yellow px-3 py-2 text-sm text-ink" role="status">
              {notice}
            </p>
          ) : null}
          <div className="mt-8 min-w-0">
            {pages.length === 0 && docPages.length === 0 ? (
              <p className="text-base text-ink">No pages yet. Add a photo, a PDF, or a Word document to start this batch.</p>
            ) : null}
            {pages.length > 0 ? (
            <BatchStrip
              pages={pages}
              onMove={(index, direction) => {
                setPages((current) => {
                  const next = index + direction;
                  if (next < 0 || next >= current.length) return current;
                  const copy = [...current];
                  const [item] = copy.splice(index, 1);
                  copy.splice(next, 0, item);
                  return copy;
                });
              }}
              onDelete={(id) => {
                setPages((current) => {
                  const page = current.find((item) => item.id === id);
                  if (page) revokePage(page);
                  return current.filter((item) => item.id !== id);
                });
              }}
              onCrop={(id) => {
                const page = pages.find((item) => item.id === id);
                if (!page) return;
                pushJobs([
                  {
                    id: page.id,
                    sourceUrl: page.sourceUrl,
                    sourceBlob: page.sourceBlob,
                    replaceId: page.id,
                    ownsSource: false,
                  },
                ]);
              }}
              onRetake={(id) => {
                retakeId.current = id;
                cameraInput.current?.click();
              }}
            />
            ) : null}
            {docPages.length > 0 ? (
              <ul className="mt-4 flex max-w-xl flex-col gap-3">
                {docPages.map((doc) => (
                  <li key={doc.id} className="border-2 border-ink bg-paper px-3 py-3 text-ink">
                    <p className="nw-mono text-[12px]">{doc.name}</p>
                    <p className="mt-2 text-sm">
                      {doc.text.slice(0, 160)}
                      {doc.text.length > 160 ? "…" : ""}
                    </p>
                    <div className="mt-3">
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => setDocPages((current) => current.filter((item) => item.id !== doc.id))}
                      >
                        Remove
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          {failedStored.length > 0 ? (
            <ul className="mt-8 flex max-w-xl flex-col gap-3">
              {failedStored.map((page) => (
                <li key={page.id} className="border-2 border-ink bg-yellow px-3 py-3 text-ink">
                  <p>{page.ocrError || "This page could not be read. The photo is still saved."}</p>
                  <div className="mt-3">
                    <Button type="button" variant="secondary" onClick={() => void retryStored(page.id)}>
                      Retry
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="mt-8">
            <Button
              type="button"
              className="w-full sm:w-auto"
              disabled={pages.length === 0 && docPages.length === 0}
              onClick={() => {
                setPlaceCount(pages.length + docPages.length);
                setStep("place");
              }}
            >
              Where does this belong?
            </Button>
          </div>
        </>
      ) : null}

      {step === "place" ? (
        notebook && isNotebookError(notebook) ? (
          <p className="text-lg text-ink" role="alert">
            {notebook.error}
          </p>
        ) : !notebook ? (
          <PixelLoader caption="Opening your notebook…" tone="on-paper" />
        ) : (
          <PlaceStep
            subjects={subjects}
            topics={topics}
            pageCount={placeCount}
            needsReading={pages.length > 0}
            error={saveError}
            onBack={() => setStep("capture")}
            onSave={(subjectName, topicName) => void readHandwriting(subjectName, topicName)}
          />
        )
      ) : null}

      {step === "consent" ? (
        <p className="max-w-xl text-lg text-ink">Photos are saved on this device. Choose how to read them.</p>
      ) : null}

      <OcrConsentDialog
        open={step === "consent"}
        onContinue={() => void chooseCloud()}
        onDeviceOnly={() => void chooseDevice()}
      />

      {cameraOpen ? (
        <LiveCamera
          onClose={() => setCameraOpen(false)}
          onUnavailable={(message) => {
            setCameraOpen(false);
            setNotice(message);
          }}
          onCapture={(blob) => {
            setCameraOpen(false);
            const replacing = retakeId.current;
            retakeId.current = null;
            void addFiles([new File([blob], "page.jpg", { type: "image/jpeg" })], replacing ?? undefined);
          }}
        />
      ) : null}

      {cropQueue.active ? (
        <CropEditor
          key={cropQueue.active.sourceUrl}
          sourceUrl={cropQueue.active.sourceUrl}
          onCancel={onCropCancel}
          onConfirm={onCropConfirm}
        />
      ) : null}
    </main>
  );
}
