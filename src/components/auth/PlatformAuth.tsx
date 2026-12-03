import { Link, useNavigate } from '@tanstack/react-router';
import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft } from 'lucide-react';
import logo from '@/assets/hub/logo-small.webp';
import { supabase } from '@/integrations/supabase/client';
import { useAccountSession } from '@/features/auth';
import { cn } from '@/lib/utils';

/**
 * The ONE sign-in / create-account page for the whole JSK Gaming platform (Rummy, Teen Patti, Aviator, Roulette).
 * Same fields and same look whichever game the player came from; only the line under the title names that game.
 * Anything game-specific (for example Teen Patti's username and avatar) is asked once, inside that game, the first time it is opened.
 */
const GAMES: [string, string][] = [['/teenpatti', 'JSK Teen Patti'], ['/aviator', 'JSK Aviator'], ['/roulette', 'JSK Roulette'], ['/rummy', 'JSK Rummy'], ['/play', 'JSK Rummy'], ['/table', 'JSK Rummy'], ['/room', 'JSK Rummy']];
const gameFor = (next: string) => GAMES.find(([p]) => next === p || next.startsWith(p + '/'))?.[1] ?? null;
const field = 'h-11 w-full rounded-lg border border-[#e8b84a]/40 bg-[#060b1f] px-3 text-sm text-white outline-hidden placeholder:text-white/35 focus-visible:ring-2 focus-visible:ring-[#f0b93a]';
const GOLD_BTN = 'bg-[linear-gradient(180deg,#ffe28a,#f0b93a_55%,#c78a12)] text-[#2a1b04] font-bold shadow-[0_2px_14px_-2px_rgba(240,185,58,0.7)] transition hover:brightness-110 disabled:opacity-60';

export function PlatformAuth({ next, startSignup = false }: { next: string; startSignup?: boolean }) {
  const navigate = useNavigate();
  const { user, ready } = useAccountSession();
  const [mode, setMode] = useState<'login' | 'signup' | 'forgot'>(startSignup ? 'signup' : 'login');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const game = gameFor(next);

  useEffect(() => { if (ready && user && !busy && mode !== 'forgot') void navigate({ href: next }); }, [ready, user, busy, mode, next, navigate]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setError(''); setNotice(''); setBusy(true);
    const f = new FormData(e.currentTarget);
    const email = String(f.get('email') ?? '').trim(); const password = String(f.get('password') ?? '');
    try {
      if (mode === 'forgot') {
        const r = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/reset-password` });
        if (r.error) throw r.error;
        setNotice('Check your email for a password reset link.');
      } else if (mode === 'signup') {
        if (f.get('adult') !== 'on') throw new Error('You must confirm that you are 18 or older.');
        const r = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: `${window.location.origin}/auth?next=${encodeURIComponent(next)}`, data: { display_name: String(f.get('name') ?? 'Player').trim(), age_confirmed: 'true' } } });
        if (r.error) throw r.error;
        if (!r.data.session) setNotice('Check your email to confirm your account, then sign in.'); else await navigate({ href: next });
      } else {
        const r = await supabase.auth.signInWithPassword({ email, password });
        if (r.error) throw r.error;
        await navigate({ href: next });
      }
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to sign in.'); } finally { setBusy(false); }
  }
  async function google() {
    setBusy(true); setError('');
    sessionStorage.setItem('jsk-return', next);
    const r = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${window.location.origin}/auth?next=${encodeURIComponent(next)}` } });
    if (r.error) { setError(r.error.message); setBusy(false); }
  }
  const switchTo = (m: 'login' | 'signup' | 'forgot') => { setMode(m); setError(''); setNotice(''); };

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-[radial-gradient(ellipse_at_top,#14214f_0%,#0a1230_45%,#050818_100%)] px-4 py-8 text-white" data-testid="platform-auth">
      <div className="w-full max-w-sm">
        <Link to="/" className="mb-2 inline-flex items-center gap-1 text-xs text-white/60 hover:text-[#f6dc8b]"><ArrowLeft className="h-3.5 w-3.5" />JSK Gaming</Link>
        <div className="text-center">
          <img src={logo} alt="JSK Gaming" className="mx-auto h-24 w-auto" />
          <p className="font-display mt-1 text-2xl font-extrabold tracking-wide text-[#f6c750]">JSK GAMING</p>
          <p className="mt-1 text-sm text-white/70" data-testid="auth-game">{game ? `Sign in to play ${game}` : 'One Platform. Multiple Games.'}</p>
        </div>
        <div className="mt-5 rounded-2xl border border-[#e8b84a]/45 bg-[#0a1230]/85 p-5 shadow-[0_0_30px_-10px_rgba(240,185,58,0.5)]">
          <h1 className="font-display mb-4 text-xl font-bold">{mode === 'signup' ? 'Create your account' : mode === 'forgot' ? 'Reset password' : 'Welcome back'}</h1>
          <form onSubmit={submit} className="space-y-3.5">
            {mode === 'signup' && <div><label htmlFor="name" className="mb-1 block text-xs text-white/70">Display name</label><input id="name" name="name" required minLength={2} maxLength={40} autoComplete="nickname" className={field} /></div>}
            <div><label htmlFor="email" className="mb-1 block text-xs text-white/70">Email</label><input id="email" name="email" type="email" required autoComplete="email" className={field} /></div>
            {mode !== 'forgot' && <div><label htmlFor="password" className="mb-1 block text-xs text-white/70">Password</label><input id="password" name="password" type="password" required minLength={8} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} className={field} /></div>}
            {mode === 'signup' && <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="adult" className="mt-0.5 size-4 accent-[#f0b93a]" /><span>I confirm that I am 18 or older.</span></label>}
            {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
            {notice && <p role="status" className="text-sm text-emerald-300">{notice}</p>}
            <button type="submit" disabled={busy} className={cn('h-11 w-full rounded-xl text-base', GOLD_BTN)}>{busy ? 'Please wait…' : mode === 'signup' ? 'Create account' : mode === 'forgot' ? 'Send reset link' : 'Sign in'}</button>
          </form>
          <div className="mt-3 flex justify-between text-sm">
            <button type="button" className="text-[#f0b93a] hover:underline" onClick={() => switchTo(mode === 'signup' ? 'login' : 'signup')}>{mode === 'signup' ? 'Sign in' : 'Create account'}</button>
            {mode !== 'forgot' && <button type="button" className="text-[#f0b93a] hover:underline" onClick={() => switchTo('forgot')}>Forgot password?</button>}
          </div>
          {mode !== 'forgot' && (
            <>
              <div className="relative my-4 text-center text-[11px] text-white/50"><span className="relative z-10 bg-[#0a1230] px-2">or continue with</span><div className="absolute inset-x-0 top-1/2 border-t border-white/15" /></div>
              <button type="button" disabled={busy} onClick={() => void google()} className="google-signin flex h-11 w-full items-center justify-center gap-2.5 rounded-lg border px-3 text-sm font-medium hover:opacity-90 disabled:opacity-60" style={{ backgroundColor: '#131314', borderColor: '#8E918F', color: '#E3E3E3' }}>
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" className="h-[18px] w-[18px]" aria-hidden="true">
                  <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
                  <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
                  <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" />
                  <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
                </svg>
                Continue with Google
              </button>
            </>
          )}
        </div>
        <p className="mt-4 text-center text-xs text-white/55">One account for Rummy, Teen Patti, Aviator and Roulette.</p>
      </div>
    </main>
  );
}
