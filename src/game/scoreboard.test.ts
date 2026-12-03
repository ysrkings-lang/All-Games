import {describe, expect, it} from 'vitest';
import {createMatch, settleMatch} from './match';
import {scoreboard, scoreText} from './scoreboard';

describe('scoreText', () => {
  it('shows points for point games', () => {
    expect(scoreText({status: 'Playing', remaining: null, totalPoints: 0})).toBe('0 pts');
    expect(scoreText({status: 'Playing', remaining: null, totalPoints: 37})).toBe('37 pts');
  });
  it('shows points left in pool games and OUT when eliminated', () => {
    expect(scoreText({status: 'Playing', remaining: 64, totalPoints: 37})).toBe('64 left');
    expect(scoreText({status: 'Eliminated', remaining: 0, totalPoints: 101})).toBe('OUT');
  });
  it('matches what the scoreboard rows of a fresh match give', () => {
    const rows = scoreboard(settleMatch(createMatch(['You', 'Asha'], 1)));
    expect(rows.map(scoreText)).toEqual(['0 pts', '0 pts']);
    const pool = scoreboard(createMatch(['You', 'Asha'], 101));
    expect(pool.map(scoreText)).toEqual(['101 left', '101 left']);
  });
});
