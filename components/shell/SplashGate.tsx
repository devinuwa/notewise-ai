"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { usePathname, useSearchParams } from "next/navigation";
import { ListenProvider, useListen } from "@/components/listen/ListenProvider";
import { MiniPlayer } from "@/components/listen/MiniPlayer";
import { OcrRunner } from "@/components/shell/OcrRunner";
import { BottomNav } from "@/components/shell/BottomNav";
import { Header } from "@/components/shell/Header";
import { PixelLoader } from "@/components/ui/PixelLoader";
import { getDb } from "@/lib/db";

const SplashContext = createContext(false);

export function useSplashDone() {
  return useContext(SplashContext);
}

const MARKETING_PATHS = new Set(["/about", "/guide", "/privacy", "/welcome"]);

export function SplashGate({ children }: { children: React.ReactNode }) {
  return (
    <ListenProvider>
      <Shell>{children}</Shell>
    </ListenProvider>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const listen = useListen();
  const [phase, setPhase] = useState<"splash" | "exit" | "done">("splash");
  // Object wrapper so "no settings row yet" is distinct from "still loading".
  const profile = useLiveQuery(async () => {
    const row = await getDb().settings.get("local");
    return { name: row?.name?.trim() ?? "" };
  });
  const hasProfile = Boolean(profile?.name);
  const profileKnown = profile !== undefined;
  const starting = pathname === "/" && searchParams.get("start") === "1";

  // The splash used to hold for a fixed 600ms and clear at 1160ms whether
  // the app was ready or not. It now leaves as soon as the shell's own
  // readiness signal — the saved profile read, which is what decides the
  // chrome below — has resolved. There is no minimum hold: the only time
  // the splash spends after readiness is the exit fade itself (320ms, or
  // 200ms with reduced motion). A failsafe keeps a stalled storage read
  // from trapping anyone behind the splash.
  useEffect(() => {
    if (phase !== "splash") return;
    // 0ms once the profile read has resolved — the timer only keeps the
    // state change out of the effect body; it is not a designed hold.
    const exitAt = window.setTimeout(() => setPhase("exit"), profileKnown ? 0 : 1500);
    return () => window.clearTimeout(exitAt);
  }, [phase, profileKnown]);

  useEffect(() => {
    if (phase !== "exit") return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const doneAt = window.setTimeout(() => setPhase("done"), reduce ? 200 : 320);
    return () => window.clearTimeout(doneAt);
  }, [phase]);

  const live = pathname === "/tutor/live";
  const marketing =
    MARKETING_PATHS.has(pathname) ||
    (pathname === "/" && profileKnown && !hasProfile) ||
    (pathname === "/" && starting && !hasProfile);
  const hideAppChrome = live || pathname === "/cleared" || marketing || phase === "splash";
  const hideNav = hideAppChrome;
  const pad = hideNav ? "min-h-dvh" : "shell-pad min-h-dvh";
  const withPlayer = !live && !marketing && listen.cues.length > 0 ? `${pad} has-listen` : pad;

  return (
    <SplashContext.Provider value={phase !== "splash"}>
      <OcrRunner />
      {hideAppChrome ? null : <Header />}
      <div id={marketing ? undefined : "content"} className={withPlayer}>
        {children}
      </div>
      {hideNav ? null : <BottomNav />}
      {live || marketing ? null : <MiniPlayer />}
      {phase === "done" ? null : (
        <div
          className={phase === "exit" ? "splash is-leaving" : "splash"}
          role="status"
          aria-live="polite"
          aria-label="Loading NoteWise"
        >
          <PixelLoader />
        </div>
      )}
    </SplashContext.Provider>
  );
}
