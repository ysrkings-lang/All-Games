import { describe, expect, it } from 'vitest';
import { CHAT_FREQUENCY, CHAT_LINES, TELUGU_SHARE, computerSays, pickChat, seededRandom, shouldChat, type ChatEvent, type ChatLang } from './chatter';

describe('computer chat lines', () => {
  it('every event has English and Telugu lines, none empty', () => {
    for (const e of Object.keys(CHAT_LINES) as ChatEvent[]) for (const l of ['en', 'te'] as ChatLang[]) { expect(CHAT_LINES[e][l].length).toBeGreaterThanOrEqual(3); expect(CHAT_LINES[e][l].every((x) => x.trim().length > 0)).toBe(true); }
  });
  it('avoids recently used lines when it can', () => {
    const all = CHAT_LINES.end.en;
    expect(pickChat('end', 'en', all.slice(0, 2), () => 0)).toBe(all[2]);
    expect(CHAT_LINES.end.en).toContain(pickChat('end', 'en', all, () => 0)); // everything used: it repeats rather than staying silent
  });
  it('contains no links, numbers or rude words', () => {
    for (const e of Object.keys(CHAT_LINES) as ChatEvent[]) for (const l of ['en', 'te'] as ChatLang[]) for (const x of CHAT_LINES[e][l]) { expect(x).not.toMatch(/https?:|www\.|\d{3,}/i); expect(x.toLowerCase()).not.toMatch(/fuck|shit|bitch|bastard/); }
  });
});

describe('when a computer speaks', () => {
  it('welcome, start, declare and end always speak', () => { for (const e of ['welcome', 'start', 'declare', 'end'] as ChatEvent[]) expect(shouldChat(e, 0, 1, () => 0.99)).toBe(true); });
  it('a reaction to a move is rare: not within the minimum gap, and only with a small chance', () => {
    expect(CHAT_FREQUENCY.minGapMs).toBeGreaterThanOrEqual(15_000);
    expect(shouldChat('move', 0, 5000, () => 0)).toBe(false);
    expect(shouldChat('move', 0, 20_000, () => 0.9)).toBe(false);
    expect(shouldChat('move', 0, 20_000, () => 0.1)).toBe(true);
  });
});

describe('same seed, same words for everyone at the table', () => {
  it('seededRandom repeats for a seed and differs between seeds', () => {
    expect([seededRandom('a')(), seededRandom('a')()]).toEqual([seededRandom('a')(), seededRandom('a')()]);
    expect(seededRandom('room-1')()).not.toBe(seededRandom('room-2')());
  });
  it('computerSays gives the same speaker and line for the same seed, and only ever a computer', () => {
    const computers = ['Ravi', 'Priya', 'Arjun'];
    const a = computerSays('welcome', computers, 'room-9:1:0', []);
    const b = computerSays('welcome', computers, 'room-9:1:0', []);
    expect(a).toEqual(b);
    expect(computers).toContain(a!.speaker);
    expect(CHAT_LINES.welcome[a!.lang]).toContain(a!.body);
  });
  it('nobody speaks when there is no computer player', () => expect(computerSays('end', [], 'x', [])).toBeNull());
  it('Telugu is used part of the time (about the stated share)', () => {
    let te = 0; const n = 400;
    for (let i = 0; i < n; i++) if (computerSays('move', ['Ravi'], `seed-${i}`, [])!.lang === 'te') te++;
    expect(te / n).toBeGreaterThan(TELUGU_SHARE - 0.1);
    expect(te / n).toBeLessThan(TELUGU_SHARE + 0.1);
  });
});
