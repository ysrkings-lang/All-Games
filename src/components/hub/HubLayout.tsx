import { Link } from '@tanstack/react-router';
import { lazy, Suspense, useState, type ReactNode } from 'react';
import { LayoutGrid, Bell, ChevronDown, Eye, EyeOff, Flame, Gamepad2, Gift, Headset, History, Home, Landmark, LogOut, Medal, Menu, Plus, Radio, ShieldCheck, Trophy, User, Users, Wallet } from 'lucide-react';
import logoBig from '@/assets/hub/logo-big.webp';
import logoBigSm from '@/assets/hub/logo-big-sm.webp';
import logoSmall from '@/assets/hub/logo-small.webp';
import tileRummy from '@/assets/hub/tile-rummy-sm.webp';
import tileAviator from '@/assets/hub/tile-aviator-sm.webp';
import tileRoulette from '@/assets/hub/tile-roulette-sm.webp';
import tileTeenPatti from '@/assets/hub/tile-teenpatti-sm.webp';
import { WalletNotice } from '@/components/wallet/WalletNotice';
import { SiteBanners } from '@/components/site/SiteGate';
import { NotificationBell } from '@/components/social/NotificationBell';
import { InstallButton } from '@/components/site/PwaPrompts';
import { GameCard, GHOST_BUTTON, GOLD_BUTTON, JskBadge, SectionHeader, SkeletonCard, StatCard } from '@/components/jsk/kit';
import { cn } from '@/lib/utils';
import { DAILY_REWARD_ENABLED, DEPOSITS_ENABLED, TOPUP_ENABLED, WITHDRAWALS_ENABLED } from '@/game/social-policy';
import { WELCOME_CREDIT } from '@/game/coin-policy';
import { MIN_RECHARGE } from '@/features/recharge-policy';
import { TEEN_PATTI_OPEN } from '@/features/teenpatti/flag';
import { AVIATOR_OPEN } from '@/features/aviator/flag';
import { ROULETTE_OPEN } from '@/features/roulette/flag';
import { featuredGame, visibleSections, type GameId, type HomeData } from '@/features/home/sections';

const HubMenu = lazy(() => import('./HubMenu'));

/** The games on the platform. A game whose switch is off shows "Coming soon". */
export const HUB_GAMES = [
  { id: 'rummy', name: 'Rummy', tagline: '13-card Indian Rummy on a real felt table', tile: tileRummy, to: '/rummy' as '/rummy' | null },
  { id: 'aviator', name: 'Aviator', tagline: 'Watch it climb. Cash out in time.', tile: tileAviator, to: (AVIATOR_OPEN ? '/aviator' : null) as '/aviator' | null },
  { id: 'roulette', name: 'Roulette', tagline: 'A 3D wheel, a fair spin, every time.', tile: tileRoulette, to: (ROULETTE_OPEN ? '/roulette' : null) as '/roulette' | null },
  { id: 'teenpatti', name: 'Teen Patti', tagline: 'Six tables, from Beginner to VIP.', tile: tileTeenPatti, to: (TEEN_PATTI_OPEN ? '/teenpatti' : null) as '/teenpatti' | null },
] as const;
const GAME_NAME: Record<GameId, string> = { rummy: 'Rummy', teenpatti: 'Teen Patti', aviator: 'Aviator', roulette: 'Roulette' };
const GAME_TO: Record<GameId, string | null> = { rummy: '/rummy', teenpatti: TEEN_PATTI_OPEN ? '/teenpatti' : null, aviator: AVIATOR_OPEN ? '/aviator' : null, roulette: ROULETTE_OPEN ? '/roulette' : null };

// The artwork was cut out of a picture, so its edges fade out into the page instead of showing a box.
const FADE: React.CSSProperties = {
  maskImage: 'linear-gradient(90deg,transparent,#000 7%,#000 93%,transparent),linear-gradient(180deg,transparent,#000 7%,#000 93%,transparent)',
  WebkitMaskImage: 'linear-gradient(90deg,transparent,#000 7%,#000 93%,transparent),linear-gradient(180deg,transparent,#000 7%,#000 93%,transparent)',
  maskComposite: 'intersect',
  WebkitMaskComposite: 'source-in',
};

export interface HubLayoutProps {
  signedIn: boolean;
  name?: string | undefined;
  coins: number | null;
  onLogout: () => void;
  message?: string | undefined;
  /** Public numbers for the home sections; null/undefined while loading or when unavailable. */
  home?: HomeData | null | undefined;
  homeLoading?: boolean | undefined;
  /** The player's last games (newest first); undefined when unknown. */
  recent?: GameId[] | undefined;
}

export function SignedInStrip({ name, coins }: { name?: string | undefined; coins: number | null }) {
  const [hidden, setHidden] = useState(false);
  const initial = (name ?? 'P').trim().charAt(0).toUpperCase() || 'P';
  return (
    <section data-testid="hub-wallet" aria-label="Your account" className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-card)] border border-gold/40 bg-[var(--gradient-panel)] p-3 shadow-[var(--shadow-md)]">
      <div className="flex min-w-0 items-center gap-3">
        <span aria-hidden="true" className="grid h-12 w-12 shrink-0 place-items-center rounded-full border-2 border-gold bg-navy-950 font-display text-xl font-bold text-gold">{initial}</span>
        <div className="min-w-0">
          <p className="truncate text-sm text-muted-foreground">Welcome back, <span className="font-semibold text-foreground">{name ?? 'Player'}</span></p>
          <p className="flex items-center gap-2 text-xl font-extrabold tabular-nums"><Wallet className="h-5 w-5 text-gold" aria-hidden="true" />{hidden ? '•••• coins' : `${(coins ?? 0).toLocaleString('en-IN')} coins`}
            <button type="button" aria-label={hidden ? 'Show balance' : 'Hide balance'} onClick={() => setHidden((h) => !h)} className="grid h-11 w-11 place-items-center text-muted-foreground">{hidden ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}</button></p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {DAILY_REWARD_ENABLED && <Link to="/teenpatti" className={cn('flex min-h-11 items-center gap-1.5 rounded-xl px-4 text-sm', GHOST_BUTTON)}><Gift className="h-4 w-4 text-gold" />Daily reward</Link>}
        {TOPUP_ENABLED && <Link to="/coins" className={cn('flex min-h-11 items-center gap-1.5 rounded-xl px-4 text-sm', GHOST_BUTTON)}><Plus className="h-4 w-4 text-gold" />Top up</Link>}
        <Link to="/coins" className={cn('flex min-h-11 items-center gap-1.5 rounded-xl px-4 text-sm', GOLD_BUTTON)}><Plus className="h-4 w-4" />Deposit</Link>
        {WITHDRAWALS_ENABLED && <Link to="/withdraw" className={cn('flex min-h-11 items-center gap-1.5 rounded-xl px-4 text-sm', GHOST_BUTTON)}><Landmark className="h-4 w-4 text-gold" />Withdraw</Link>}
        <Link to="/dashboard" data-testid="my-results-link" className={cn('flex min-h-11 items-center gap-1.5 rounded-xl px-4 text-sm', GHOST_BUTTON)}><LayoutGrid className="h-4 w-4 text-gold" />My results</Link>
      </div>
    </section>
  );
}

function SignedOutStrip() {
  return (
    <section aria-label="Sign in" className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-card)] border border-gold/40 bg-[var(--gradient-panel)] p-3">
      <p className="text-sm text-muted-foreground">Sign in to see your wallet and play. New players get {WELCOME_CREDIT.toLocaleString('en-IN')} free coins.</p>
      <div className="flex gap-2"><Link to="/auth" search={{ next: '/', admin: false }} className={cn('flex min-h-11 items-center rounded-xl px-5 text-sm', GHOST_BUTTON)}>Login</Link><Link to="/auth" search={{ next: '/', admin: false, signup: true }} className={cn('flex min-h-11 items-center rounded-xl px-5 text-sm', GOLD_BUTTON)}>Register</Link></div>
    </section>
  );
}

export function HubLayout({ signedIn, name, coins, onLogout, message, home, homeLoading, recent }: HubLayoutProps): ReactNode {
  const [menu, setMenu] = useState(false);
  const [gamesOpen, setGamesOpen] = useState(false);
  const show = visibleSections(home, recent, signedIn, DAILY_REWARD_ENABLED);
  const featured = featuredGame(home);
  const NAV = [
    { to: '/', label: 'Home', icon: Home },
    { to: '/tournaments', label: 'Tournaments', icon: Trophy },
    { href: '#offers', label: 'Offers', icon: Gift },
    { to: '/dashboard', label: 'My Dashboard', icon: LayoutGrid },
    { to: '/social', label: 'Friends', icon: Users },
    { to: '/clubs', label: 'Clubs', icon: Trophy },
    { to: '/wallet', label: 'Wallet', icon: Wallet },
    { to: '/coins', label: 'Deposit', icon: Plus },
    ...(WITHDRAWALS_ENABLED ? [{ to: '/withdraw', label: 'Withdraw', icon: Landmark }] : []),
  ] as const;
  const navLink = 'flex min-h-11 items-center gap-2 px-3 text-[15px] font-semibold hover:text-gold';
  return (
    <main className="min-h-dvh bg-[var(--gradient-hero)] text-foreground">
      <WalletNotice signedIn={signedIn} />
      <SiteBanners />
      <header className="sticky top-0 z-30 border-b border-gold/20 bg-navy-950/90 pt-[var(--safe-top)] backdrop-blur">
        <div className="mx-auto flex max-w-[1240px] items-center gap-4 px-4 py-2 lg:px-6">
          <button type="button" aria-label="Open menu" onClick={() => setMenu(true)} className="grid h-11 w-11 place-items-center rounded-lg border border-gold/40 text-gold lg:hidden"><Menu className="h-6 w-6" /></button>
          <Link to="/" aria-label="JSK Gaming home" className="mx-auto lg:mx-0"><img src={logoSmall} alt="JSK Gaming" width={448} height={392} className="h-12 w-auto object-contain lg:h-[58px]" style={FADE} /></Link>
          <nav aria-label="Main" className="mx-auto hidden items-center gap-1 lg:flex">
            <Link to="/" className="flex min-h-11 items-center gap-2 border-b-2 border-gold px-3 text-[15px] font-semibold text-gold"><Home className="h-5 w-5" />Home</Link>
            <div className="relative">
              <button type="button" aria-expanded={gamesOpen} onClick={() => setGamesOpen((o) => !o)} className={navLink}><Gamepad2 className="h-5 w-5 text-gold" />All Games<ChevronDown className="h-4 w-4" /></button>
              {gamesOpen && (
                <div role="menu" className="absolute left-0 top-full z-40 mt-1 w-52 overflow-hidden rounded-xl border border-gold/50 bg-popover shadow-[var(--shadow-lg)]">
                  {HUB_GAMES.map((g) => g.to ? <Link key={g.id} to={g.to} role="menuitem" onClick={() => setGamesOpen(false)} className="block px-4 py-3 hover:bg-white/10">JSK {g.name}</Link> : <span key={g.id} role="menuitem" aria-disabled="true" className="flex items-center justify-between px-4 py-3 text-white/45">JSK {g.name}<span className="text-[10px] tracking-wider">SOON</span></span>)}
                </div>
              )}
            </div>
            <a href="#offers" className={navLink}><Gift className="h-5 w-5 text-gold" />Offers</a>
            <Link to="/tournaments" className={navLink}><Trophy className="h-5 w-5 text-gold" />Tournaments</Link>
            <Link to="/wallet" className={cn(navLink, 'hidden xl:flex')}><Wallet className="h-5 w-5 text-gold" />Wallet</Link>
            <Link to="/coins" className={cn(navLink, 'hidden xl:flex')}><Plus className="h-5 w-5 text-gold" />Deposit</Link>
            {WITHDRAWALS_ENABLED && <Link to="/withdraw" className={cn(navLink, 'hidden xl:flex')}><Landmark className="h-5 w-5 text-gold" />Withdraw</Link>}
          </nav>
          <div className="flex items-center gap-2">
            <Link to="/transactions" aria-label="Coin activity" className="grid h-11 w-11 place-items-center rounded-full border border-gold/40 text-gold hover:bg-white/10 lg:hidden"><Bell className="h-5 w-5" /></Link>
            {signedIn ? (
              <>
                <NotificationBell />
                <Link to="/profile" aria-label="My profile" className={cn('hidden min-h-11 items-center gap-2 rounded-xl px-4 text-[15px] sm:flex', GOLD_BUTTON)}><User className="h-5 w-5" /><span className="max-w-[10rem] truncate">{name ?? 'Player'}</span></Link>
                <Link to="/profile" aria-label="My profile" className="grid h-11 w-11 place-items-center rounded-full border-2 border-gold text-gold sm:hidden"><User className="h-5 w-5" /></Link>
                <button type="button" aria-label="Sign out" title="Sign out" onClick={onLogout} className="hidden h-11 w-11 place-items-center rounded-full border border-gold/40 text-gold hover:bg-white/10 lg:grid"><LogOut className="h-5 w-5" /></button>
              </>
            ) : (
              <>
                <Link to="/auth" search={{ next: '/', admin: false }} className={cn('hidden min-h-11 items-center rounded-xl px-5 text-[15px] lg:flex', GHOST_BUTTON)}>Login</Link>
                <Link to="/auth" search={{ next: '/', admin: false, signup: true }} className={cn('hidden min-h-11 items-center rounded-xl px-5 text-[15px] lg:flex', GOLD_BUTTON)}>Register</Link>
                <Link to="/auth" search={{ next: '/', admin: false }} aria-label="Login" className="grid h-11 w-11 place-items-center rounded-full border-2 border-gold text-gold lg:hidden"><User className="h-5 w-5" /></Link>
              </>
            )}
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1240px] px-4 lg:px-8">
        {/* hero */}
        <section aria-label="JSK Gaming" className="relative overflow-hidden pt-5 lg:pt-8">
          <div className="grid items-center gap-4 lg:grid-cols-[1.1fr_1fr]">
            <div className="text-center lg:text-left">
              <h1 className="font-display text-[length:var(--text-display)] font-extrabold leading-none tracking-wide drop-shadow-[0_3px_14px_rgba(0,0,0,0.6)]"><span className="text-gold">JSK GAMING</span></h1>
              <p className="mt-3 font-serif text-2xl italic text-foreground sm:text-3xl">One Platform. Multiple Games.</p>
              <p className="mx-auto mt-2 max-w-md text-muted-foreground lg:mx-0">Rummy, Teen Patti, Aviator and Roulette. One wallet, one account, fair play.</p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-3 lg:justify-start">
                {/* Not a link to one game: the platform has four, so "Play now" takes the player down to the Games cards to choose. */}
                <a href="#games" data-testid="hero-play" className={cn('flex min-h-12 items-center gap-2 rounded-full px-9 text-lg', GOLD_BUTTON)}>▶ Play now</a>
                {!signedIn && <Link to="/auth" search={{ next: '/', admin: false, signup: true }} className={cn('flex min-h-12 items-center rounded-full px-7', GHOST_BUTTON)}>Register free</Link>}
                <InstallButton />
              </div>
              <ul className="mt-5 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm lg:justify-start" aria-label="Highlights">
                <li className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 shrink-0 text-gold" strokeWidth={1.5} />Secure sign-in</li>
                <li className="flex items-center gap-2"><Headset className="h-5 w-5 shrink-0 text-gold" strokeWidth={1.5} />Computer players marked AI</li>
                {show.online && home?.online && <li data-testid="online-total" className="flex items-center gap-2"><Radio className="h-5 w-5 shrink-0 text-success" strokeWidth={1.5} />{home.online.total} playing now</li>}
              </ul>
            </div>
            <img src={logoBigSm} srcSet={`${logoBigSm} 640w, ${logoBig} 1180w`} sizes="(min-width: 1024px) 520px, 90vw" alt="JSK Gaming" width={1180} height={690} fetchPriority="high" className="mx-auto max-h-[300px] w-auto max-w-full object-contain" style={FADE} />
          </div>
        </section>

        <div className="mt-5">{signedIn ? <SignedInStrip name={name} coins={coins} /> : <SignedOutStrip />}</div>
        {message && <p role="status" className="mt-4 text-center text-sm text-muted-foreground">{message}</p>}

        {/* the games */}
        <section id="games" aria-labelledby="games-h" className="scroll-mt-24 pt-8">
          <SectionHeader id="games-h" title="Games" />
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
            {HUB_GAMES.map((g) => <GameCard key={g.id} id={g.id} name={g.name} tagline={g.tagline} art={g.tile} to={g.to} featured={g.id === featured} online={home?.online?.byGame[g.id] ?? null} width={480} height={400} />)}
          </div>
        </section>

        {homeLoading && !home && <section aria-label="Loading" className="pt-8"><div className="grid grid-cols-2 gap-3 lg:grid-cols-4"><SkeletonCard /><SkeletonCard /></div></section>}

        {show.recent && recent && (
          <section data-testid="home-recent" aria-labelledby="recent-h" className="pt-8">
            <SectionHeader id="recent-h" title="Recently played" />
            <div className="flex flex-wrap gap-2">{recent.map((g) => { const to = GAME_TO[g]; return to ? <Link key={g} to={to as '/rummy'} className={cn('flex min-h-11 items-center gap-2 rounded-xl px-4 text-sm', GHOST_BUTTON)}><History className="h-4 w-4 text-gold" />JSK {GAME_NAME[g]}</Link> : null; })}</div>
          </section>
        )}

        {show.popular && home?.popular && (
          <section data-testid="home-popular" aria-labelledby="pop-h" className="pt-8">
            <SectionHeader id="pop-h" title="Popular this week">Most games started in the last 7 days</SectionHeader>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{home.popular.slice(0, 4).map((p, i) => <StatCard key={p.game} label={i === 0 ? 'Most played' : `#${i + 1}`} value={`JSK ${GAME_NAME[p.game]}`} hint={`${p.sessions.toLocaleString('en-IN')} games`} icon={<Flame className="h-4 w-4 text-gold" />} />)}</div>
          </section>
        )}

        {show.liveTables && home?.liveTables && (
          <section data-testid="home-live" aria-labelledby="live-h" className="pt-8">
            <SectionHeader id="live-h" title="Live tables">Open seats right now</SectionHeader>
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{home.liveTables.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-3 rounded-xl border border-gold/25 bg-[var(--gradient-panel)] p-3">
                <div className="min-w-0"><p className="truncate font-semibold">{t.title}</p><p className="text-sm text-muted-foreground">{t.seatsFree} of {t.capacity} seats free</p></div>
                <Link to={t.href as '/rummy'} className={cn('flex min-h-11 shrink-0 items-center rounded-xl px-4 text-sm', GOLD_BUTTON)}>Join</Link>
              </li>))}</ul>
          </section>
        )}

        {show.leaderboard && home?.leaderboard && (
          <section data-testid="home-leaderboard" aria-labelledby="lb-h" className="pt-8">
            <SectionHeader id="lb-h" title="Leaderboard" />
            <ol className="grid gap-2">{home.leaderboard.slice(0, 5).map((r, i) => <li key={`${r.name}-${i}`} className="flex items-center gap-3 rounded-xl border border-gold/20 bg-white/[0.03] px-3 py-2"><Medal className="h-5 w-5 text-gold" /><span className="w-6 font-bold tabular-nums">{i + 1}</span><span className="min-w-0 flex-1 truncate">{r.name}</span><span className="tabular-nums text-muted-foreground">{r.score.toLocaleString('en-IN')}</span></li>)}</ol>
          </section>
        )}

        {/* offers: the real ones */}
        <section id="offers" aria-labelledby="offers-h" className="scroll-mt-24 py-8">
          <SectionHeader id="offers-h" title="Offers" />
          <div className="grid gap-4 md:grid-cols-2">
            <div className="flex flex-col items-start gap-3 rounded-[var(--radius-card)] border border-gold/50 bg-[linear-gradient(135deg,oklch(0.24_0.1_285),oklch(0.2_0.09_300))] p-4 sm:flex-row sm:items-center">
              <Gift className="h-10 w-10 shrink-0 text-gold" strokeWidth={1.4} />
              <div className="min-w-0 flex-1"><p className="font-serif text-xl italic">Welcome gift</p><p className="text-sm text-muted-foreground">{WELCOME_CREDIT.toLocaleString('en-IN')} free coins when you register: one wallet for Rummy, Teen Patti, Aviator and Roulette.</p></div>
              {!signedIn && <Link to="/auth" search={{ next: '/', admin: false, signup: true }} className={cn('flex min-h-11 shrink-0 items-center rounded-xl px-4 text-[15px]', GOLD_BUTTON)}>Register</Link>}
            </div>
            {DEPOSITS_ENABLED && <div className="flex flex-col items-start gap-3 rounded-[var(--radius-card)] border border-gold/40 bg-[var(--gradient-panel)] p-4 sm:flex-row sm:items-center">
              <Plus className="h-10 w-10 shrink-0 text-gold" strokeWidth={1.4} />
              <div className="min-w-0 flex-1"><p className="font-serif text-xl italic">Recharge plans</p><p className="text-sm text-muted-foreground">Pick a plan from ₹{MIN_RECHARGE} (₹5, ₹10, ₹20, ₹50, ₹100 and bigger) and your coins are added once the payment is verified.</p></div>
              <Link to="/deposit" className={cn('flex min-h-11 shrink-0 items-center rounded-xl px-4 text-[15px]', GHOST_BUTTON)}>Add Cash</Link>
            </div>}
          </div>
        </section>
      </div>

      {/* footer */}
      <footer className="border-t border-gold/20 bg-navy-950/80 px-4 py-8 text-sm">
        <div className="mx-auto grid max-w-[1240px] gap-6 lg:grid-cols-[1.4fr_1fr] lg:px-4">
          <div id="about" className="scroll-mt-24">
            <p className="font-display text-lg font-bold"><span className="text-gold">JSK GAMING</span></p>
            <p className="mt-2 max-w-md text-muted-foreground">About: one platform with Rummy, Teen Patti, Aviator and Roulette, sharing one coin wallet.</p>
            <p data-testid="responsible-play" className="mt-3 flex max-w-md items-start gap-2 rounded-xl border border-gold/30 bg-white/[0.03] p-3 text-muted-foreground"><JskBadge tone="ruby">18+</JskBadge><span>Only for players aged 18 and above. Play responsibly: set limits, take breaks, and never play with money you cannot afford to lose.</span></p>
          </div>
          <nav aria-label="Footer" className="grid grid-cols-2 content-start gap-x-6 sm:grid-cols-3 lg:grid-cols-2">
            <a href="#about" className="flex min-h-11 items-center hover:text-gold">About</a>
            <Link to="/faq" className="flex min-h-11 items-center hover:text-gold">FAQ</Link>
            <Link to="/terms" className="flex min-h-11 items-center hover:text-gold">Terms</Link>
            <Link to="/privacy" className="flex min-h-11 items-center hover:text-gold">Privacy</Link>
            <Link to="/help" className="flex min-h-11 items-center hover:text-gold">Support</Link>
          </nav>
        </div>
        <p className="mx-auto mt-6 max-w-[1240px] text-xs text-muted-foreground lg:px-4">© JSK Gaming. Computer players are always marked AI.</p>
      </footer>

      {menu && <Suspense fallback={null}><HubMenu open={menu} onOpenChange={setMenu} nav={NAV} games={HUB_GAMES} signedIn={signedIn} onLogout={onLogout} /></Suspense>}
    </main>
  );
}
