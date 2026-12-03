// Real device orientation lock via Fullscreen + Screen Orientation APIs (Android Chrome / installed PWA).
type LockableOrientation = ScreenOrientation & { lock?: (o: string) => Promise<void>; unlock?: () => void };

export async function enterLandscape(): Promise<boolean> {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.({ navigationUI: "hide" });
  } catch { /* not allowed */ }
  try {
    await (screen.orientation as LockableOrientation).lock?.("landscape");
    return true;
  } catch { return false; }
}

export async function exitLandscape() {
  try { (screen.orientation as LockableOrientation).unlock?.(); } catch { /* ignore */ }
  try { if (document.fullscreenElement) await document.exitFullscreen(); } catch { /* ignore */ }
}
