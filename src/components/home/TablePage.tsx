import { Link, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { ArrowLeft, ArrowRight, LogOut, Plus, PlayCircle, User, Users, Wallet } from 'lucide-react';
import logo from '@/assets/jsk-logo.png';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAccountSession } from '@/features/auth';
import { accountOptions } from '@/features/account-query';
import { joinRoom } from '@/features/rooms.functions';
import { supabase } from '@/integrations/supabase/client';
import { enterLandscape } from '@/game/orientation';
import { TABLE_LEVELS, validMatchCoins, defaultTableLevel, canAffordTable, HOUSE_FEE_PERCENT, twoPlayerExample } from '@/game/coin-policy';
import { isPool, modeLabel, type Mode } from '@/game/match';
import { coinsToRupees, type GameCategory } from '@/components/home/HomeLayout';
import { DEPOSITS_ENABLED } from '@/game/social-policy';
import { NotEnoughCoins } from '@/components/wallet/NotEnoughCoins';
import { cn } from '@/lib/utils';

export const GAME_IDS: GameCategory[] = ['points', 'pool', 'deals', 'practice'];
const MODES: Record<GameCategory, Mode[]> = { points: [1], pool: [101, 201], deals: [2, 3, 300], practice: [1, 2, 3, 101, 201, 300] };
const TITLES: Record<GameCategory, string> = { points: 'Points Rummy', pool: 'Pool Rummy', deals: 'Deals Rummy', practice: 'Practice' };
const GOLD_BTN = 'bg-[linear-gradient(180deg,#f6dc8b,#e0b347_55%,#b98524)] text-[#2a1b04] font-bold shadow-[0_2px_10px_-2px_rgba(230,180,60,0.7)] transition hover:brightness-110';
const scoring = (m: Mode) => (m === 1 ? 'Max 80 points' : isPool(m) ? `Out at ${m} points` : `${m * 80} match chips`);

/** The page after "Play Now": its own page (no home sidebar or banners) with the speed, table level and the table list. */
export function TablePage({ game }: { game: GameCategory }) {
  const navigate = useNavigate();
  const query = useQueryClient();
  const { user, ready } = useAccountSession();
  const account = useQuery({ ...accountOptions, enabled: !!user });
  const join = useServerFn(joinRoom);
  const [speed, setSpeed] = useState<30 | 60>(30);
  const [pickedLevel, setPickedLevel] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const balance = user && account.data ? account.data.coins : null;
  // Table level: what the player picked if they can afford it, otherwise the highest level their balance covers.
  const coins: number = pickedLevel !== null && (balance === null || canAffordTable(balance, pickedLevel)) ? pickedLevel : defaultTableLevel(balance);
  const practiceOnly = game === 'practice';

  async function play(players: number, online: boolean, m: Mode) {
    setMessage('');
    if (!validMatchCoins(coins)) { setMessage('Choose one of the table levels.'); return; }
    if (online && !user) { await navigate({ to: '/auth', search: { next: `/play/${game}`, admin: false } }); return; }
    setBusy(true);
    try {
      await enterLandscape();
      if (online) { const id = await join({ data: { code: '', kind: 'online', mode: m, capacity: players as 2 | 4 | 6, coins, speed } }); await navigate({ to: '/room/$roomId', params: { roomId: id } }); }
      else await navigate({ to: '/table', search: { players: players as 2 | 4 | 6, entry: coins, mode: m, speed } });
    } catch (e) { setMessage(e instanceof Error ? e.message : 'Unable to join table.'); } finally { setBusy(false); }
  }
  async function logout() {
    await query.cancelQueries(); query.clear();
    const r = await supabase.auth.signOut();
    if (r.error) { setMessage(r.error.message); return; }
    await navigate({ to: '/auth', search: { next: '/', admin: false }, replace: true });
  }

  return (
    <main className="min-h-dvh bg-[radial-gradient(ellipse_at_top,#0c3a24_0%,#041a0f_55%,#020d07_100%)] text-white">
      <header className="border-b border-[#d9a93a]/25 bg-[#03150c]/90">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          <Link to="/" className="flex items-center gap-3" aria-label="JSK Rummy home">
            <img src={logo} alt="JSK Rummy" className="h-14 w-14 object-contain" />
            <span className="leading-tight"><span className="block font-display text-xl font-extrabold text-[#f1c85a] sm:text-2xl">JSK RUMMY</span><span className="block text-xs tracking-[0.25em] text-white/80">KINGS INDIA</span></span>
          </Link>
          {user ? (
            <div className="flex items-center gap-2">
              <Link to="/profile" className={cn('flex items-center gap-2 rounded-xl px-4 py-2.5', GOLD_BTN)}><User className="h-5 w-5" /><span className="max-w-[9rem] truncate">{account.data?.profile.display_name ?? 'Player'}</span></Link>
              <button type="button" aria-label="Sign out" title="Sign out" onClick={logout} className="grid h-11 w-11 place-items-center rounded-full border border-[#d9a93a]/40 text-[#e8bf55] hover:bg-white/10"><LogOut className="h-5 w-5" /></button>
            </div>
          ) : (
            <Link to="/auth" search={{ next: `/play/${game}`, admin: false }} aria-disabled={!ready} className={cn('flex items-center gap-2 whitespace-nowrap rounded-xl px-5 py-2.5', GOLD_BTN)}><User className="h-5 w-5" />Sign In</Link>
          )}
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-4 pb-10">
        {/* wallet strip */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 py-5">
          <div className="flex items-center gap-3" data-testid="home-wallet">
            <Wallet className="h-9 w-9 text-[#e8bf55]" />
            <div><p className="text-xs text-white/60">{user ? 'YOUR COINS' : 'PLAYER WALLET'}</p><p className="text-xl font-extrabold">{user ? <>{(account.data?.coins ?? 0).toLocaleString()} <span className="text-sm font-normal text-white/60">· ₹{coinsToRupees(account.data?.coins ?? 0)}</span></> : <span className="text-sm font-normal text-white/60">Sign in to view</span>}</p></div>
          </div>
          <div className="flex flex-wrap gap-2">
            {DEPOSITS_ENABLED&&<Link to="/deposit" className={cn('flex items-center gap-2 rounded-xl px-5 py-3', GOLD_BTN)}><Plus className="h-5 w-5" />Virtual Coins</Link>}
            <Link to="/history" className="flex items-center gap-2 rounded-xl border border-[#d9a93a]/50 bg-[#0a3d25]/70 px-5 py-3 font-semibold hover:bg-[#0f5a35]"><PlayCircle className="h-5 w-5 text-[#e8bf55]" />Game Results</Link>
          </div>
        </div>

        <section data-testid="table-setup" aria-label={`${TITLES[game]} tables`} className="pt-6">
          <div className="mb-5 flex items-center gap-3">
            <Button asChild variant="outline" size="icon" className="border-[#d9a93a]/50 bg-transparent text-white hover:bg-white/10"><Link to="/rummy" aria-label="Back to games" title="Back to games"><ArrowLeft /></Link></Button>
            <h1 className="font-display text-2xl font-bold text-[#f1c85a]">{TITLES[game]}</h1>
          </div>
          <Tabs value={String(speed)} onValueChange={(v) => setSpeed(v === '60' ? 60 : 30)} className="mb-5"><TabsList><TabsTrigger value="30">Fast · 30s</TabsTrigger><TabsTrigger value="60">Normal · 60s</TabsTrigger></TabsList></Tabs>
          {!practiceOnly && (
            <div className="mb-5">
              <p id="table-level-label" className="text-sm font-medium">Table level · coins</p>
              <div role="group" aria-labelledby="table-level-label" className="mt-2 flex flex-wrap gap-2">
                {TABLE_LEVELS.map((n) => { const locked = balance !== null && !canAffordTable(balance, n); return <Button key={n} data-testid={`level-${n}`} aria-pressed={coins === n} variant={coins === n ? 'default' : 'outline'} disabled={locked} onClick={() => setPickedLevel(n)}>{locked ? `Need ${n.toLocaleString()} coins` : n.toLocaleString()}</Button>; })}
              </div>
              <p data-testid="fee-note" className="mt-2 text-sm text-white/70">The winner takes all stakes minus a {HOUSE_FEE_PERCENT}% platform fee. With 2 players at {coins.toLocaleString()} coins: the winner gets {twoPlayerExample(coins).winnerGets.toLocaleString()}, the platform keeps {twoPlayerExample(coins).fee.toLocaleString()}.</p>
              <p data-testid="ai-notice" className="mt-1 text-sm text-white/70">Computer players (marked <b>AI</b>) may join your table when there are not enough people. They play by the same rules, and the coins you win or lose against them are settled by the platform. This applies before you stake any coins.</p>
            </div>
          )}
          {!practiceOnly && user && account.data && account.data.coins < coins && <NotEnoughCoins need={coins} className="mb-3" />}
          <div className="overflow-x-auto rounded-xl border border-[#d9a93a]/30">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead className="bg-[#0a2c1b] text-white/70"><tr>{['Game type', 'Max players', practiceOnly ? 'Entry' : 'Table level', 'Scoring', ''].map((h, i) => <th key={i} scope="col" className="px-4 py-3 font-medium">{h}</th>)}</tr></thead>
              <tbody>
                {MODES[game].flatMap((m) => [2, 4, 6].map((n) => (
                  <tr key={`${m}-${n}`} className="border-t border-white/10 odd:bg-black/20 even:bg-black/10">
                    <td className="px-4 py-4 font-bold">{modeLabel(m)}</td>
                    <td className="px-4 py-4"><span className="flex items-center gap-2 whitespace-nowrap"><Users className="h-4 w-4 text-gold" />{n} players</span></td>
                    <td className="px-4 py-4 font-semibold text-gold">{practiceOnly ? 'Free practice' : validMatchCoins(coins) ? `${coins.toLocaleString()} coins` : '—'}</td>
                    <td className="px-4 py-4 text-white/70">{scoring(m)}</td>
                    <td className="px-4 py-3"><div className="flex flex-wrap justify-end gap-2">
                      {!practiceOnly && (user && account.data && account.data.coins < coins
                        ? <Button size="sm" disabled>Not enough coins</Button>
                        : <Button size="sm" disabled={busy || !validMatchCoins(coins) || (!!user && !account.data)} onClick={() => play(n, true, m)}>Play online<ArrowRight /></Button>)}
                      <Button size="sm" disabled={busy} variant={practiceOnly ? 'default' : 'ghost'} className={cn(!practiceOnly && 'text-white/70')} onClick={() => play(n, false, m)}>Practice table</Button>
                    </div></td>
                  </tr>
                )))}
              </tbody>
            </table>
          </div>
          <p className="mt-4 text-xs text-white/60">When no one else is available, open online seats are filled by computer players (marked AI).</p>
          {(message || account.error) && <p role="status" className="mt-4 text-sm text-white/75">{message || account.error?.message}</p>}
        </section>
      </div>
    </main>
  );
}
