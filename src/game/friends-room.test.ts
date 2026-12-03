import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH, ROOM_IDLE_MINUTES, coinShortage, isJoinableCode, isNewStyleCode, planStart } from './friends-room';

describe('room codes', () => {
  it('are 6 characters from an alphabet without 0, O, 1 and I', () => {
    expect(ROOM_CODE_LENGTH).toBe(6);
    for (const bad of ['0', 'O', '1', 'I']) expect(ROOM_CODE_ALPHABET).not.toContain(bad);
    expect(new Set(ROOM_CODE_ALPHABET).size).toBe(ROOM_CODE_ALPHABET.length); // no repeats
    expect(ROOM_CODE_ALPHABET).toHaveLength(32);
  });
  it('recognises new-style codes, and still accepts the old 6-character codes of rooms that already exist', () => {
    expect(isNewStyleCode('K7M2QX')).toBe(true);
    expect(isNewStyleCode('K7M2Q0')).toBe(false);
    expect(isNewStyleCode('ABCDE')).toBe(false);
    expect(isJoinableCode('A1B2C3')).toBe(true); // an old code (hex digits) still joins
    expect(isJoinableCode('abc')).toBe(false);
    expect(isJoinableCode('ABC-12')).toBe(false);
  });
});

describe('starting a friends room', () => {
  const rnd = (() => { let i = 0; return () => ((i++ * 0.37) % 1); })();
  it('needs at least two people unless computer players fill the seats', () => {
    expect(() => planStart(['Asha'], 4, false)).toThrow(/at least one friend/);
    expect(planStart(['Asha', 'Ravi'], 4, false)).toEqual({ names: ['Asha', 'Ravi'], bots: [false, false] });
    expect(() => planStart([], 4, true)).toThrow(/Join the room first/);
  });
  it('fills only the EMPTY seats with computer players, after the people, with names different from theirs', () => {
    const plan = planStart(['Asha', 'Ravi'], 6, true, rnd);
    expect(plan.names).toHaveLength(6);
    expect(plan.bots).toEqual([false, false, true, true, true, true]);
    expect(plan.names.slice(0, 2)).toEqual(['Asha', 'Ravi']);
    expect(new Set(plan.names).size).toBe(6);
    expect(planStart(['Asha'], 2, true, rnd).bots).toEqual([false, true]);
    expect(planStart(['A', 'B'], 2, true, rnd).bots).toEqual([false, false]); // a full room gets no computer players
  });
  it('never seats more people than there are seats', () => {
    expect(() => planStart(['a', 'b', 'c'], 2, false)).toThrow(/more players than seats/);
  });
});

describe('wallet check message', () => {
  it('says "Need X coins" when the balance is below the table level', () => {
    expect(coinShortage(50, 100)).toBe('Need 100 coins');
    expect(coinShortage(99, 1000)).toBe('Need 1,000 coins');
    expect(coinShortage(100, 100)).toBeNull();
    expect(coinShortage(5000, 1000)).toBeNull();
  });
});

describe('migration 0019 matches the rules (needs the migration applied to be live; this checks the file)', () => {
  const sql = readFileSync('drizzle/migrations/0019_private_rooms.sql', 'utf8');
  it('uses the same code alphabet and length, unique among active rooms only', () => {
    expect(sql).toContain(`alphabet constant text := '${ROOM_CODE_ALPHABET}'`);
    expect(sql).toContain(`FOR i IN 1..${ROOM_CODE_LENGTH} LOOP`);
    expect(sql).toMatch(/CREATE UNIQUE INDEX rooms_active_code_key ON public\.rooms \(code\) WHERE status IN \('waiting', 'playing'\)/);
    expect(sql).toMatch(/DROP CONSTRAINT rooms_code_key/);
    expect(sql).toMatch(/ALTER COLUMN code SET DEFAULT public\.new_room_code\(\)/);
  });
  it('expires idle rooms after the same number of minutes as the app says', () => {
    expect(sql.match(new RegExp(`interval '${ROOM_IDLE_MINUTES} minutes'`, 'g'))!.length).toBeGreaterThanOrEqual(3);
  });
  it('joining by code finds only friends rooms (never public matchmaking), and the wallet message names the amount', () => {
    expect(sql).toMatch(/WHERE code=upper\(room_code\) AND kind='friends' AND status IN \('waiting','playing'\)/);
    expect(sql).toContain("RAISE EXCEPTION 'Need % coins', coins");
    expect(sql).toContain("RAISE EXCEPTION 'Need % coins', r.match_coins");
    expect(sql).toMatch(/IF n>=r\.capacity THEN RAISE EXCEPTION 'Room is full'/); // seats still capped on the server
  });
  it('matchmaking is unchanged: public rooms are only the "online" kind', () => {
    expect(sql).toMatch(/WHERE x\.kind='online' AND x\.mode=deal_mode AND x\.capacity=seats/);
  });
  it('leaving a waiting room closes the seat gap without two players on one seat, passes the host on, and closes an empty room', () => {
    expect(sql).toMatch(/SET seat = -seat WHERE room_id = rid AND seat > s/);
    expect(sql).toMatch(/SET seat = -seat - 1 WHERE room_id = rid AND seat < 0/);
    expect(sql).toMatch(/UPDATE public\.rooms SET host_id = next_host/);
    expect(sql).toMatch(/RETURN 'closed'/);
  });
  it('is closed to the browser: only the server (service role) may call the new functions', () => {
    for (const fn of ['new_room_code()', 'expire_idle_rooms()', 'leave_waiting_room(uuid, uuid)']) {
      expect(sql).toContain(`REVOKE ALL ON FUNCTION public.${fn} FROM PUBLIC, anon, authenticated`);
      expect(sql).toContain(`GRANT EXECUTE ON FUNCTION public.${fn} TO service_role`);
    }
  });
  it('does not touch wallets, coins or the ledger', () => {
    expect(sql).not.toMatch(/UPDATE public\.(wallets|coin_ledger|payment_requests)/);
  });
});
