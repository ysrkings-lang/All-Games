import { describe, expect, it } from 'vitest';
import { EMPTY_HOME, featuredGame, lastThreeGames, popularGames, visibleSections, type HomeData } from './sections';

const FULL: HomeData = {
  online: { total: 12, byGame: { rummy: 7 } },
  popular: [{ game: 'rummy', sessions: 9 }],
  liveTables: [{ id: 't1', game: 'rummy', title: 'Rummy · 1000 coins', seatsFree: 2, capacity: 4, href: '/rummy' }],
  leaderboard: [{ name: 'Asha', score: 10 }],
  featured: 'teenpatti',
};

describe('home sections hide when their source is missing', () => {
  it('shows nothing optional without data', () => {
    for (const home of [null, undefined, EMPTY_HOME]) {
      expect(visibleSections(home, undefined, true)).toEqual({ online: false, popular: false, liveTables: false, leaderboard: false, recent: false, dailyReward: false });
    }
  });
  it('hides empty lists and zero online instead of showing empty boxes', () => {
    const s = visibleSections({ ...EMPTY_HOME, online: { total: 0, byGame: {} }, popular: [], liveTables: [], leaderboard: [] }, [], true);
    expect(Object.values(s).some(Boolean)).toBe(false);
  });
  it('shows each section only when its own source has data', () => {
    expect(visibleSections(FULL, ['rummy'], true)).toMatchObject({ online: true, popular: true, liveTables: true, leaderboard: true, recent: true });
    expect(visibleSections({ ...FULL, liveTables: null }, ['rummy'], true).liveTables).toBe(false);
    expect(visibleSections({ ...FULL, popular: null }, ['rummy'], true).popular).toBe(false);
  });
  it('recently played needs a signed-in player; the daily reward needs its switch', () => {
    expect(visibleSections(FULL, ['rummy'], false).recent).toBe(false);
    expect(visibleSections(FULL, [], true).recent).toBe(false);
    expect(visibleSections(FULL, [], true, false).dailyReward).toBe(false);
    expect(visibleSections(FULL, [], true, true).dailyReward).toBe(true);
    expect(visibleSections(FULL, [], false, true).dailyReward).toBe(false);
  });
  it('featured game is the admin pick, otherwise Rummy', () => {
    expect(featuredGame(null)).toBe('rummy');
    expect(featuredGame(EMPTY_HOME)).toBe('rummy');
    expect(featuredGame(FULL)).toBe('teenpatti');
  });
});

describe('home data helpers', () => {
  it('last three games are distinct, newest first, known games only', () => {
    expect(lastThreeGames([{ game: 'rummy' }, { game: 'rummy' }, { game: 'x' }, { game: null }, { game: 'aviator' }, { game: 'roulette' }, { game: 'teenpatti' }])).toEqual(['rummy', 'aviator', 'roulette']);
    expect(lastThreeGames([])).toEqual([]);
  });
  it('popular games are counted and sorted', () => {
    expect(popularGames([{ game: 'aviator' }, { game: 'rummy' }, { game: 'rummy' }, { game: 'zzz' }, { game: null }])).toEqual([{ game: 'rummy', sessions: 2 }, { game: 'aviator', sessions: 1 }]);
    expect(popularGames([])).toEqual([]);
  });
});
