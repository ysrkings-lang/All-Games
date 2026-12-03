import { describe, expect, it } from 'vitest';
import { createMatch } from './match';
import { botTurn } from './table';
import { rigAiDeclare } from './test-scenarios';

describe('rigAiDeclare (test setup used by the browser tests)', () => {
  it('the computer on turn declares a valid hand every time, whatever the shuffle', () => {
    for (let i = 0; i < 200; i++) {
      const next = botTurn(rigAiDeclare(createMatch(['You', 'Bot'], 1, 30).table));
      expect(['show', 'over']).toContain(next.phase);
      expect(next.winner).toBe('p1');
    }
  });
});
