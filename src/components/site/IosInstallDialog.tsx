import { Share, SquarePlus } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

/** Share, then Add to Home Screen: iPhone and iPad have no install prompt, so we show the steps. Loaded only when opened. */
export default function IosInstallDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-gold/40 bg-popover text-foreground">
        <DialogHeader><DialogTitle className="font-display text-gold">Install JSK Gaming</DialogTitle><DialogDescription>Add it to your Home Screen to play full screen.</DialogDescription></DialogHeader>
        <ol data-testid="ios-steps" className="grid gap-3 text-sm">
          <li className="flex items-center gap-3"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-gold/50 font-bold text-gold">1</span><span>Tap the <Share className="inline h-4 w-4 align-text-bottom text-gold" aria-hidden="true" /> <strong>Share</strong> button in Safari.</span></li>
          <li className="flex items-center gap-3"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-gold/50 font-bold text-gold">2</span><span>Scroll down and tap <SquarePlus className="inline h-4 w-4 align-text-bottom text-gold" aria-hidden="true" /> <strong>Add to Home Screen</strong>.</span></li>
          <li className="flex items-center gap-3"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-gold/50 font-bold text-gold">3</span><span>Tap <strong>Add</strong>. JSK Gaming now opens like an app.</span></li>
        </ol>
      </DialogContent>
    </Dialog>
  );
}
