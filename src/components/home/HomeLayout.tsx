import { Link } from '@tanstack/react-router';
import { useState, type ReactNode } from 'react';
import { ArrowRight, BarChart3, Bell, ChevronRight, Clock, Coins, Eye, EyeOff, FileText, Gamepad2, Home, LayoutGrid, LogOut, Menu, PlayCircle, Plus, Trophy, User, Users, Wallet } from 'lucide-react';
import logo from '@/assets/jsk-logo.png';
import heroArt from '@/assets/home/hero-art.jpg';
import cardPoints from '@/assets/home/card-points.png';
import cardPool from '@/assets/home/card-pool.png';
import cardDeals from '@/assets/home/card-deals.png';
import cardPractice from '@/assets/home/card-practice.png';
import chipsBanner from '@/assets/home/chips-banner.png';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { DEPOSITS_ENABLED } from '@/game/social-policy';
import { cn } from '@/lib/utils';
import { CHIP_TABLES_OPEN } from '@/features/virtual-coins/flag';

export type GameCategory = 'points' | 'pool' | 'deals' | 'practice';

const GOLD_BTN = 'bg-[linear-gradient(180deg,#f6dc8b,#e0b347_55%,#b98524)] text-[#2a1b04] font-bold shadow-[0_2px_10px_-2px_rgba(230,180,60,0.7)] transition hover:brightness-110 active:scale-[0.97]';
const PANEL = 'rounded-2xl border border-[#d9a93a]/45 bg-[linear-gradient(180deg,rgba(10,52,32,0.92),rgba(3,22,13,0.95))] shadow-[0_0_28px_-10px_rgba(230,180,60,0.5)]';

const GAMES: { id: GameCategory; title: [string, string]; art: string; bg: string; glow: string }[] = [
  { id: 'points', title: ['POINTS', 'RUMMY'], art: cardPoints, bg: 'from-[#0f5a35] to-[#04180e]', glow: 'hover:shadow-[0_0_36px_-2px_rgba(60,200,120,0.55)]' },
  { id: 'pool', title: ['POOL', 'RUMMY'], art: cardPool, bg: 'from-[#6b0f1e] to-[#230408]', glow: 'hover:shadow-[0_0_36px_-2px_rgba(230,70,90,0.55)]' },
  { id: 'deals', title: ['DEALS', 'RUMMY'], art: cardDeals, bg: 'from-[#4a1b7d] to-[#14072a]', glow: 'hover:shadow-[0_0_36px_-2px_rgba(170,100,255,0.55)]' },
  { id: 'practice', title: ['', 'PRACTICE'], art: cardPractice, bg: 'from-[#0f4590] to-[#051432]', glow: 'hover:shadow-[0_0_36px_-2px_rgba(70,140,255,0.55)]' },
];

const SIDE_LINKS = [
  { to: '/friends', label: 'Friends Room', icon: Users },
  { to: '/tournaments', label: 'Tournaments', icon: Trophy },
  { to: '/wallet', label: 'Coin History', icon: Clock },
  { to: '/dashboard', label: 'My Dashboard', icon: LayoutGrid },
  { to: '/chip-lobby', label: 'Chip Lobby', icon: Coins },
  { to: '/coin-statements', label: 'Statements', icon: FileText },
] as const;

const NAV = [
  { to: '/rummy', label: 'Home', icon: Home },
  { href: '#games', label: 'Games', icon: Gamepad2 },
  { to: '/tournaments', label: 'Tournaments', icon: Trophy },
  { to: '/history', label: 'Leaderboard', icon: BarChart3 },
] as const;

export interface HomeLayoutProps {
  signedIn: boolean;
  ready: boolean;
  name?: string | undefined;
  coins: number | null;
  onLogout: () => void;
  onPlay: (c: GameCategory) => void;
  joinRow: ReactNode;
  message?: string | undefined;
  /** When set, replaces the home sections (used for the table list after Play Now). */
  view?: ReactNode;
}

/** Rupees shown for a coin balance (2 coins = Rs 1, the same rate withdrawals use). */
export const coinsToRupees = (coins: number) => (coins / 2).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function WalletCard({ signedIn, coins }: { signedIn: boolean; coins: number | null }) {
  const [hidden, setHidden] = useState(false);
  return (
    <div data-testid="home-wallet" className="rounded-2xl border border-[#d9a93a]/50 bg-black/25 p-3">
      <div className="flex items-center gap-3">
        <Wallet className="h-9 w-9 shrink-0 text-[#e8bf55]" />
        <div className="min-w-0 flex-1">
          <p className="text-sm text-white/90">Player Wallet</p>
          <p className="truncate text-xl font-extrabold text-white">{hidden ? '•••• coins' : `${(signedIn && coins !== null ? coins : 0).toLocaleString('en-IN')} coins`}</p>
        </div>
        <button type="button" aria-label={hidden ? 'Show balance' : 'Hide balance'} onClick={() => setHidden((h) => !h)} className="rounded-full p-1.5 text-[#e8bf55] hover:bg-white/10">
          {hidden ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
        </button>
      </div>
      <p className="mt-2 border-t border-white/10 pt-2 text-xs text-white/60">{signedIn ? <>YOUR COINS {hidden ? '••••' : (coins ?? 0).toLocaleString()}</> : 'PLAYER WALLET · sign in to view'}</p>
    </div>
  );
}

function SideContent({ signedIn, coins, onNavigate }: { signedIn: boolean; coins: number | null; onNavigate?: () => void }) {
  return (
    <div className="flex flex-col gap-3">
      <WalletCard signedIn={signedIn} coins={coins} />
      {DEPOSITS_ENABLED&&<Link to="/deposit" onClick={onNavigate} className={cn('flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-lg', GOLD_BTN)}><Plus className="h-5 w-5" />Virtual Coins</Link>}
      <Link to="/history" onClick={onNavigate} className="flex items-center justify-center gap-2 rounded-xl border border-[#d9a93a]/50 bg-[#0a3d25]/70 px-4 py-3 text-base font-semibold text-white transition hover:bg-[#0f5a35]"><PlayCircle className="h-5 w-5 text-[#e8bf55]" />Game Results</Link>
      <nav aria-label="Account shortcuts" className="mt-2 rounded-2xl border border-[#d9a93a]/30 bg-black/20 py-2">
        {SIDE_LINKS.filter((l) => CHIP_TABLES_OPEN || (l.to !== '/chip-lobby' && l.to !== '/coin-statements')).map((l, i) => (
          <Link key={l.to} to={l.to} onClick={onNavigate} className={cn('flex items-center gap-4 px-5 py-3.5 text-[15px] font-medium text-white transition hover:bg-white/5 hover:text-[#f3d27a]', i > 0 && 'border-t border-white/5')}>
            <l.icon className="h-7 w-7 text-[#e8bf55]" strokeWidth={1.6} />{l.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}

export function HomeLayout({ signedIn, ready, name, coins, onLogout, onPlay, joinRow, message, view }: HomeLayoutProps) {
  const [menu, setMenu] = useState(false);
  return (
    <main className="min-h-dvh bg-[radial-gradient(ellipse_at_top,#0c3a24_0%,#041a0f_55%,#020d07_100%)] text-white">
      {/* header */}
      <header className="sticky top-0 z-30 border-b border-[#d9a93a]/25 bg-[#03150c]/90 backdrop-blur">
        <div className="mx-auto flex max-w-[1840px] items-center gap-3 px-4 py-2.5 lg:px-6">
          <button type="button" aria-label="Open menu" onClick={() => setMenu(true)} className="rounded-lg border border-[#d9a93a]/40 p-2 text-[#e8bf55] xl:hidden"><Menu className="h-6 w-6" /></button>
          <Link to="/" className="flex items-center gap-3" aria-label="JSK Rummy home">
            <img src={logo} alt="JSK Rummy" className="h-14 w-14 object-contain lg:h-16 lg:w-16" />
            <span className="hidden leading-tight min-[460px]:block"><span className="block font-display text-xl font-extrabold tracking-wide text-[#f1c85a] sm:text-2xl lg:text-3xl">JSK RUMMY</span><span className="block text-[11px] tracking-[0.25em] text-white/80 sm:text-sm">KINGS INDIA</span></span>
          </Link>
          <nav aria-label="Main" className="mx-auto hidden items-center gap-1 rounded-2xl border border-[#d9a93a]/30 bg-black/30 p-1.5 xl:flex">
            {NAV.map((n, i) => {
              const cls = cn('flex items-center gap-2 rounded-xl px-5 py-2.5 text-[15px] font-semibold transition', i === 0 ? 'border border-[#d9a93a]/70 bg-[#0d4a2c] text-white shadow-[0_0_14px_-4px_rgba(230,180,60,0.7)]' : 'text-white/90 hover:bg-white/10');
              return 'href' in n ? <a key={n.label} href={n.href} className={cls}><n.icon className="h-5 w-5 text-[#e8bf55]" />{n.label}</a> : <Link key={n.label} to={n.to} className={cls}><n.icon className="h-5 w-5 text-[#e8bf55]" />{n.label}</Link>;
            })}
          </nav>
          <div className="ml-auto flex items-center gap-2 xl:ml-0">
            <Link to="/transactions" aria-label="Coin activity" className="grid h-11 w-11 place-items-center rounded-full border border-[#d9a93a]/40 bg-black/30 text-[#e8bf55] transition hover:bg-white/10"><Bell className="h-5 w-5" /></Link>
            {signedIn ? (
              <>
                <Link to="/profile" className={cn('hidden items-center gap-2 rounded-xl px-5 py-2.5 sm:flex', GOLD_BTN)}><User className="h-5 w-5" /><span className="max-w-[10rem] truncate">{name ?? 'Player'}</span></Link>
                <button type="button" aria-label="Sign out" title="Sign out" onClick={onLogout} className="grid h-11 w-11 place-items-center rounded-full border border-[#d9a93a]/40 bg-black/30 text-[#e8bf55] transition hover:bg-white/10"><LogOut className="h-5 w-5" /></button>
              </>
            ) : (
              <Link to="/auth" search={{ next: '/', admin: false }} aria-disabled={!ready} className={cn('flex items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2.5 text-base sm:px-5', GOLD_BTN)}><User className="h-5 w-5" />Sign In</Link>
            )}
          </div>
        </div>
      </header>

      <div className="mx-auto grid max-w-[1840px] gap-6 px-4 py-6 lg:grid-cols-[300px_1fr] lg:px-6">
        <aside className="hidden lg:block"><div className={cn(PANEL, 'sticky top-28 p-4')}><SideContent signedIn={signedIn} coins={coins} /></div></aside>

        <div className="@container min-w-0 space-y-6">
          <div className="lg:hidden"><WalletCard signedIn={signedIn} coins={coins} /></div>

          {view ? view : <>
          {/* hero */}
          <section aria-label="Play rummy online" className="relative overflow-hidden rounded-3xl border border-[#d9a93a]/40 bg-[#052013] shadow-[0_0_40px_-12px_rgba(230,180,60,0.4)]">
            <img src={heroArt} alt="" aria-hidden="true" className="absolute inset-y-0 right-0 h-full w-[72%] object-cover object-right opacity-35 sm:opacity-100 [mask-image:linear-gradient(90deg,transparent,#000_38%)] sm:w-[62%]" />
            <div className="relative flex min-h-[230px] flex-col justify-center gap-3 px-6 py-8 sm:min-h-[290px] sm:px-10">
              <div className="flex max-w-[24rem] flex-col items-center text-center sm:max-w-[34rem] lg:max-w-[44%]">
                <h1 className="font-display text-[clamp(1.8rem,3.05vw,3.8rem)] font-extrabold leading-[1.05] text-[#f1c85a] drop-shadow-[0_2px_12px_rgba(0,0,0,0.7)]">PLAY<br /><span className="whitespace-nowrap">RUMMY ONLINE</span></h1>
                <p className="mt-4 whitespace-nowrap text-[10px] font-semibold tracking-[0.12em] text-white @[640px]:text-sm @[900px]:text-base @[900px]:tracking-[0.18em]">POINTS • POOL • DEALS • PRACTICE</p>
              </div>
            </div>
          </section>

          {/* games */}
          <section id="games" aria-label="Choose your game" className="scroll-mt-28">
            <h2 className="mb-5 flex items-center justify-center gap-4 font-display text-xl font-bold tracking-[0.2em] text-[#f1c85a] sm:text-2xl"><span className="hidden h-px w-24 bg-gradient-to-r from-transparent to-[#d9a93a] sm:block" />♠ CHOOSE YOUR GAME ♥<span className="hidden h-px w-24 bg-gradient-to-l from-transparent to-[#d9a93a] sm:block" /></h2>
            <div className="grid grid-cols-1 gap-3 @[420px]:grid-cols-2 @[640px]:grid-cols-4 @[640px]:gap-4">
              {GAMES.map((g) => (
                <article key={g.id} data-testid={`game-card-${g.id}`} className={cn('group flex flex-col overflow-hidden rounded-3xl border-2 border-[#e0b347]/80 bg-gradient-to-b p-2 shadow-[0_0_22px_-6px_rgba(230,180,60,0.6)] transition duration-300 hover:-translate-y-1', g.bg, g.glow)}>
                  <img src={g.art} alt="" aria-hidden="true" className="aspect-[282/126] w-full rounded-2xl object-cover" />
                  <div className="flex flex-1 flex-col items-center gap-3 px-2 pb-3 pt-3">
                    <h3 className="text-center font-display text-base font-extrabold leading-tight tracking-wide text-[#f6e6b0] @[640px]:text-lg @[900px]:text-2xl [text-shadow:0_2px_8px_rgba(0,0,0,0.8)]">{g.title[0] && <span className="block">{g.title[0]}</span>}<span className="block">{g.title[1]}</span></h3>
                    <button type="button" data-testid={`play-${g.id}`} onClick={() => onPlay(g.id)} className={cn('mt-auto flex items-center gap-1 rounded-xl px-3 py-2 text-sm @[640px]:px-4 @[900px]:gap-1.5 @[900px]:px-7 @[900px]:py-2.5 @[900px]:text-lg', GOLD_BTN)}>Play Now<ChevronRight className="h-5 w-5" /></button>
                  </div>
                </article>
              ))}
            </div>
          </section>

          {/* quick access */}
          <section aria-label="Quick access" className="grid grid-cols-1 gap-3 @[420px]:grid-cols-2 @[820px]:grid-cols-4">
            {[
              { to: '/friends', icon: Users, t: 'Friends Room', s: 'Play with your friends' },
              { to: '/tournaments', icon: Trophy, t: 'Tournaments', s: 'Join & Win Big' },
              { to: '/wallet', icon: Clock, t: 'Coin History', s: 'Track your coins' },
              { to: '/dashboard', icon: LayoutGrid, t: 'My Dashboard', s: 'Manage your account' },
            ].map((q) => (
              <Link key={q.t} to={q.to} className="group flex items-center gap-3 rounded-2xl border border-[#d9a93a]/45 bg-[linear-gradient(180deg,rgba(10,60,36,0.85),rgba(4,28,17,0.9))] px-5 py-4 transition hover:border-[#f1c85a] hover:shadow-[0_0_22px_-6px_rgba(230,180,60,0.6)]">
                <q.icon className="h-8 w-8 shrink-0 text-[#e8bf55] @[900px]:h-10 @[900px]:w-10" strokeWidth={1.5} />
                <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-white @[900px]:text-lg">{q.t}</span><span className="block text-xs text-white/65 @[900px]:text-sm">{q.s}</span></span>
                <ArrowRight className="h-5 w-5 shrink-0 text-[#e8bf55] transition group-hover:translate-x-1" />
              </Link>
            ))}
          </section>

          {/* chip sessions (hidden until chip tables are switched on) */}
          {CHIP_TABLES_OPEN && <section aria-label="Virtual chip sessions" className={cn(PANEL, 'relative flex flex-col items-center gap-4 overflow-hidden rounded-[2rem] px-6 py-5 @[760px]:flex-row @[760px]:gap-6')}>
            <img src={chipsBanner} alt="" aria-hidden="true" className="h-24 w-auto shrink-0 object-contain mix-blend-lighten @[900px]:h-28" />
            <div className="min-w-0 flex-1 text-center @[760px]:text-left"><h2 className="font-display text-xl font-extrabold tracking-wide text-[#f1c85a] @[900px]:text-3xl">VIRTUAL CHIP SESSIONS</h2><p className="mt-1 text-white/85">Play with virtual chips and sharpen your skills.</p></div>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <Link to="/chip-lobby" className={cn('flex items-center gap-2 rounded-xl px-6 py-3 text-lg', GOLD_BTN)}><Coins className="h-5 w-5" />Chip Lobby<ArrowRight className="h-5 w-5" /></Link>
              <Link to="/coin-statements" className="flex items-center gap-2 rounded-xl border border-[#d9a93a]/60 bg-black/20 px-6 py-3 text-lg font-semibold text-white transition hover:bg-white/10"><FileText className="h-5 w-5" />Statements</Link>
            </div>
          </section>}

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#d9a93a]/25 bg-black/20 px-5 py-4"><p className="text-sm text-white/70">Have a friend’s room code?</p>{joinRow}</div>
          </>}
          {message && <p role="status" className="text-sm text-white/75">{message}</p>}
        </div>
      </div>

      {/* mobile / tablet menu */}
      <Sheet open={menu} onOpenChange={setMenu}>
        <SheetContent side="left" className="w-[88vw] max-w-sm overflow-y-auto border-[#d9a93a]/40 bg-[#03150c] text-white">
          <SheetHeader><SheetTitle className="font-display text-[#f1c85a]">JSK RUMMY</SheetTitle></SheetHeader>
          <nav aria-label="Menu" className="my-4 grid gap-2">
            {NAV.map((n) => 'href' in n ? <a key={n.label} href={n.href} onClick={() => setMenu(false)} className="flex items-center gap-3 rounded-xl border border-[#d9a93a]/30 px-4 py-3 font-semibold"><n.icon className="h-5 w-5 text-[#e8bf55]" />{n.label}</a> : <Link key={n.label} to={n.to} onClick={() => setMenu(false)} className="flex items-center gap-3 rounded-xl border border-[#d9a93a]/30 px-4 py-3 font-semibold"><n.icon className="h-5 w-5 text-[#e8bf55]" />{n.label}</Link>)}
          </nav>
          <SideContent signedIn={signedIn} coins={coins} onNavigate={() => setMenu(false)} />
        </SheetContent>
      </Sheet>
    </main>
  );
}
