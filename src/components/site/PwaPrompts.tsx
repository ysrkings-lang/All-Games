import { lazy, Suspense, useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { GHOST_BUTTON, GOLD_BUTTON } from '@/components/jsk/kit';
import { installMode, isStandalone, registerServiceWorker } from '@/lib/pwa';
import { cn } from '@/lib/utils';

const IosInstallDialog = lazy(() => import('./IosInstallDialog'));

interface BeforeInstallPromptEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

/** Registers the service worker and shows "Update available – tap to reload" when a newer version is waiting. */
export function UpdatePrompt() {
  const [apply, setApply] = useState<(() => void) | null>(null);
  useEffect(() => { void registerServiceWorker((fn) => setApply(() => fn)); }, []);
  if (!apply) return null;
  return (
    <div className="fixed inset-x-0 bottom-[calc(4.5rem+var(--safe-bottom))] z-[95] flex justify-center px-4 md:bottom-6">
      <button type="button" data-testid="update-available" onClick={apply} className={cn('min-h-11 rounded-full px-6 text-sm shadow-[var(--shadow-lg)]', GOLD_BUTTON)}>Update available – tap to reload</button>
    </div>
  );
}

/** "Install app": the browser's own prompt on Android and desktop Chrome, step-by-step help on iPhone/iPad, nothing when already installed. */
export function InstallButton({ className }: { className?: string }) {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [standalone, setStandalone] = useState(false);
  const [open, setOpen] = useState(false);
  const [ua, setUa] = useState('');
  useEffect(() => {
    setUa(navigator.userAgent); setStandalone(isStandalone());
    const onPrompt = (e: Event) => { e.preventDefault(); setDeferred(e as BeforeInstallPromptEvent); };
    const onInstalled = () => { setDeferred(null); setStandalone(true); };
    window.addEventListener('beforeinstallprompt', onPrompt); window.addEventListener('appinstalled', onInstalled);
    return () => { window.removeEventListener('beforeinstallprompt', onPrompt); window.removeEventListener('appinstalled', onInstalled); };
  }, []);
  const mode = installMode(ua, standalone, !!deferred);
  if (mode === 'installed' || mode === 'none') return null;
  const click = async () => {
    if (mode === 'prompt' && deferred) { await deferred.prompt(); await deferred.userChoice.catch(() => undefined); setDeferred(null); return; }
    setOpen(true);
  };
  return (
    <>
      <button type="button" data-testid="install-app" onClick={() => void click()} className={cn('flex min-h-12 items-center gap-2 rounded-full px-6 text-base', GHOST_BUTTON, className)}><Download className="h-5 w-5 text-gold" aria-hidden="true" />Install app</button>
      {open && <Suspense fallback={null}><IosInstallDialog open={open} onOpenChange={setOpen} /></Suspense>}
    </>
  );
}
