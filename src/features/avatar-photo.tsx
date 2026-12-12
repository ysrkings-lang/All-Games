import { useState, type ChangeEvent } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';

const BUCKET = 'avatars';
const MAX_INPUT = 8 * 1024 * 1024;

/** Public address of a player's photo. The file may not exist: show it with an onError fallback. */
export function avatarPhotoUrl(userId: string, version?: string | number): string {
  const url = supabase.storage.from(BUCKET).getPublicUrl(`${userId}.webp`).data.publicUrl;
  return version ? `${url}?v=${version}` : url;
}

/** Cut the picture to a centred 256x256 square and return it as a small WebP. */
async function toSquareWebp(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot prepare the photo.');
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 256, 256);
  return await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not prepare the photo.'))), 'image/webp', 0.85));
}

/** Profile page control: pick a photo, we shrink it and store it under the player's own id. */
export function PhotoUpload({ userId }: { userId: string }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [version, setVersion] = useState<number>(0);
  const [broken, setBroken] = useState(false);

  async function pick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return setMessage('Choose a JPG, PNG or WebP picture.');
    if (file.size > MAX_INPUT) return setMessage('That picture is too big (8 MB max).');
    setBusy(true);
    setMessage('');
    try {
      const blob = await toSquareWebp(file);
      const { error } = await supabase.storage.from(BUCKET).upload(`${userId}.webp`, blob, { upsert: true, contentType: 'image/webp', cacheControl: '60' });
      if (error) throw new Error(error.message);
      setBroken(false);
      setVersion(Date.now());
      setMessage('Photo saved. It shows on the tables from the next hand.');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Could not save the photo.');
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    const { error } = await supabase.storage.from(BUCKET).remove([`${userId}.webp`]);
    setBusy(false);
    if (error) return setMessage(error.message);
    setBroken(true);
    setMessage('Photo removed.');
  }

  return (
    <div data-testid="photo-upload" className="mb-6 flex items-center gap-4">
      <div className="grid h-20 w-20 place-items-center overflow-hidden rounded-full border-2 border-primary bg-card text-2xl">
        {broken ? '♔' : <img src={avatarPhotoUrl(userId, version || undefined)} alt="Your photo" className="h-full w-full object-cover" onError={() => setBroken(true)} />}
      </div>
      <div className="space-y-1.5">
        <label className="inline-block">
          <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={pick} disabled={busy} data-testid="photo-input" />
          <span className="inline-flex h-9 cursor-pointer items-center rounded-md bg-primary px-3 text-sm font-semibold text-primary-foreground">{busy ? 'Saving…' : 'Change photo'}</span>
        </label>
        {!broken && <Button type="button" variant="ghost" size="sm" onClick={remove} disabled={busy}>Remove</Button>}
        <p role="status" className="text-xs text-muted-foreground">{message}</p>
      </div>
    </div>
  );
}
