import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider, createMemoryHistory, createRootRoute, createRouter } from '@tanstack/react-router';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { HubLayout, SignedInStrip } from './HubLayout';
import type { HomeData } from '@/features/home/sections';

async function mount(node: React.ReactNode) {
  const root = createRootRoute({ component: () => <QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider> });
  const router = createRouter({ routeTree: root, history: createMemoryHistory({ initialEntries: ['/'] }) });
  await router.load();
  return render(<RouterProvider router={router} />);
}
afterEach(cleanup);

describe('home page', () => {
  it('signed-in strip shows the right balance and name', async () => {
    await mount(<SignedInStrip name="Asha" coins={12345} />);
    const strip = await screen.findByTestId('hub-wallet');
    expect(strip.textContent).toContain('12,345 coins');
    expect(strip.textContent).toContain('Asha');
  });
  it('signed-in strip shows 0 coins for a new wallet', async () => {
    await mount(<SignedInStrip name="New" coins={0} />);
    expect((await screen.findByTestId('hub-wallet')).textContent).toContain('0 coins');
  });
  it('signed-out view: hero, the four games and sign-in buttons, and no optional sections', async () => {
    await mount(<HubLayout signedIn={false} coins={null} onLogout={() => undefined} home={null} />);
    for (const id of ['rummy', 'aviator', 'roulette', 'teenpatti']) expect(await screen.findByTestId(`hub-game-${id}`)).toBeTruthy();
    expect(screen.getByTestId('hero-play').getAttribute('href')).toBe('#games'); // "Play now" goes to the Games cards, not to one game
    expect(screen.getAllByRole('link', { name: 'Register' }).length).toBeGreaterThan(0);
    expect(screen.getByTestId('responsible-play').textContent).toContain('18');
    for (const t of ['home-popular', 'home-live', 'home-leaderboard', 'home-recent', 'online-total', 'hub-wallet']) expect(screen.queryByTestId(t)).toBeNull();
  });
  it('sections appear only when their data exists', async () => {
    const home: HomeData = { online: { total: 5, byGame: {} }, popular: [{ game: 'rummy', sessions: 3 }], liveTables: [{ id: 'a', game: 'rummy', title: 'Rummy · 1000 coins', seatsFree: 1, capacity: 2, href: '/rummy' }], leaderboard: null, featured: null };
    await mount(<HubLayout signedIn={false} coins={null} onLogout={() => undefined} home={home} />);
    expect(await screen.findByTestId('home-popular')).toBeTruthy();
    expect(screen.getByTestId('home-live')).toBeTruthy();
    expect(screen.getByTestId('online-total').textContent).toContain('5');
    expect(screen.queryByTestId('home-leaderboard')).toBeNull();
  });
});
