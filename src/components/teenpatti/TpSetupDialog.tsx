import { useState, type FormEvent } from "react";
import { useServerFn } from "@tanstack/react-start";
import { updateMyProfile } from "@/features/teenpatti/lobby.functions";
import { ROYAL_AVATARS } from "@/features/teenpatti/avatars";
import { PlayerAvatar } from "@/components/teenpatti/PlayerAvatar";
import { useAuthSession } from "@/features/teenpatti/session";
import { cn } from "@/lib/utils";

/** Asked once, the first time a player opens Teen Patti: table username and avatar. Everything else comes from the shared JSK account. */
export function TpSetupDialog() {
  const { account, profile, refreshAccount } = useAuthSession();
  const save = useServerFn(updateMyProfile);
  const [username, setUsername] = useState("");
  const [avatar, setAvatar] = useState(profile?.avatar_id ?? ROYAL_AVATARS[0]!.id);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (!account?.needsSetup || !profile) return null;

  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    try {
      await save({ data: { displayName: profile!.display_name, username: username || profile!.username, avatarId: avatar, soundEnabled: profile!.sound_enabled ?? true } });
      await refreshAccount();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not save."); } finally { setBusy(false); }
  }
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4" data-testid="tp-setup">
      <form onSubmit={(e) => void submit(e)} className="w-full max-w-sm space-y-4 rounded-2xl border border-primary/40 bg-card p-5">
        <h2 className="font-display text-lg font-bold text-primary">Set up your Teen Patti table profile</h2>
        <label className="block text-sm"><span className="mb-1 block text-xs text-muted-foreground">Table username</span>
          <input name="username" value={username} onChange={(e) => setUsername(e.target.value.toLowerCase())} placeholder={profile.username} pattern="[a-z0-9_]{3,24}" maxLength={24} className="h-11 w-full rounded-lg border border-input bg-background px-3 text-sm" />
        </label>
        <div>
          <p className="mb-2 text-xs text-muted-foreground">Choose your avatar</p>
          <div className="grid grid-cols-4 gap-2">
            {ROYAL_AVATARS.map((a) => (
              <button key={a.id} type="button" aria-label={a.label} aria-pressed={avatar === a.id} onClick={() => setAvatar(a.id)} className={cn("flex justify-center rounded-lg border p-1.5", avatar === a.id ? "border-primary bg-primary/15" : "border-border")}>
                <PlayerAvatar avatarId={a.id} size="md" />
              </button>
            ))}
          </div>
        </div>
        {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
        <button type="submit" disabled={busy} className="h-11 w-full rounded-xl bg-primary font-bold text-primary-foreground disabled:opacity-60">{busy ? "Saving…" : "Start playing"}</button>
      </form>
    </div>
  );
}
