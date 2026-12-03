// PWA helpers: service worker registration with an "update available" hook, and the install prompt.
declare const __BUILD_TIME__: string | undefined;

export type InstallMode = 'installed' | 'prompt' | 'ios' | 'none';
/** What the Install button should do on this device. Pure, so it is unit-tested. */
export function installMode(ua: string, standalone: boolean, hasPrompt: boolean): InstallMode {
  if (standalone) return 'installed';
  if (hasPrompt) return 'prompt'; // Android / desktop Chrome: beforeinstallprompt fired
  if (/iphone|ipad|ipod/i.test(ua) && !/crios|fxios|edgios/i.test(ua)) return 'ios'; // Safari on iOS: Share -> Add to Home Screen
  return 'none';
}
export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia?.('(display-mode: standalone)').matches === true || (navigator as unknown as { standalone?: boolean }).standalone === true;
}

/** Registers the worker (production only). `onUpdate(apply)` is called when a newer version is waiting; call `apply()` to switch to it (the page then reloads). */
export async function registerServiceWorker(onUpdate: (apply: () => void) => void): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator) || !import.meta.env.PROD) return;
  const hadController = !!navigator.serviceWorker.controller;
  const version = typeof __BUILD_TIME__ === 'string' ? __BUILD_TIME__ : 'dev';
  let reg: ServiceWorkerRegistration;
  try { reg = await navigator.serviceWorker.register(`/sw.js?v=${encodeURIComponent(version)}`, { scope: '/', updateViaCache: 'none' }); } catch { return; }
  const offer = (w: ServiceWorker) => onUpdate(() => w.postMessage({ type: 'SKIP_WAITING' }));
  if (reg.waiting && hadController) offer(reg.waiting);
  reg.addEventListener('updatefound', () => {
    const w = reg.installing;
    w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w); });
  });
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!hadController || reloading) return; reloading = true; window.location.reload(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void reg.update().catch(() => undefined); });
}
