// What the computer players say in the table chat. Friendly, short, in English and Telugu, with limits so they never spam.
// They are always shown with an "AI" tag: this is computer chat, not people.
export type ChatEvent = 'welcome' | 'start' | 'move' | 'declare' | 'end';
export type ChatLang = 'en' | 'te';

export const CHAT_LINES: Record<ChatEvent, Record<ChatLang, string[]>> = {
  welcome: { en: ['Welcome everyone!', 'Good luck everyone!', "Let's start the game."], te: ['అందరికీ స్వాగతం!', 'అందరికీ ఆల్ ద బెస్ట్!', 'ఆట మొదలుపెడదాం.'] },
  start: { en: ['Good luck!', 'Have a great game!', 'Cards are out, all the best!'], te: ['ఆల్ ద బెస్ట్!', 'బాగా ఆడండి!', 'కార్డులు వచ్చేశాయి!'] },
  move: { en: ['Nice move!', 'Good one!', 'Interesting pick.', 'Well played!'], te: ['మంచి మూవ్!', 'బాగుంది!', 'సూపర్!', 'బాగా ఆడారు!'] },
  declare: { en: ['Well played!', 'Congratulations!', 'Great declaration!'], te: ['బాగా ఆడారు!', 'అభినందనలు!', 'సూపర్ డిక్లేర్!'] },
  end: { en: ['Good game everyone!', 'Excellent game!', 'Thanks for playing.'], te: ['మంచి ఆట!', 'అద్భుతమైన ఆట!', 'ఆడినందుకు ధన్యవాదాలు.'] },
};

/** A computer reacts to a move only now and then: at most this often, and only with this chance. */
export const CHAT_FREQUENCY = { moveChance: 0.2, minGapMs: 15_000 };
/** How often a computer writes in Telugu rather than English. */
export const TELUGU_SHARE = 0.4;
export const MAX_CHAT_LINES = 40;

/** A line for the event that is not among the recent ones, when possible. */
export function pickChat(event: ChatEvent, lang: ChatLang, recent: string[], rnd: () => number = Math.random): string {
  const all = CHAT_LINES[event][lang];
  const fresh = all.filter((l) => !recent.includes(l));
  const pool = fresh.length ? fresh : all;
  return pool[Math.floor(rnd() * pool.length)]!;
}

/** Welcome, start, declare and end always speak; reactions to a move speak rarely and never within the minimum gap. */
export function shouldChat(event: ChatEvent, lastAt: number, now: number, rnd: () => number = Math.random, f = CHAT_FREQUENCY): boolean {
  if (event !== 'move') return true;
  return now - lastAt >= f.minGapMs && rnd() < f.moveChance;
}

/** A small repeatable random generator: the same seed gives the same numbers, so every player at a table sees the same computer lines. */
export function seededRandom(seed: string): () => number {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => { h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; };
}

export interface ComputerLine { speaker: string; body: string; lang: ChatLang }
/** Who says what for one event. `computers` are the names of the computer players still in the game; nothing is said if there are none. */
export function computerSays(event: ChatEvent, computers: string[], seed: string, recent: string[]): ComputerLine | null {
  if (!computers.length) return null;
  const rnd = seededRandom(`${seed}:${event}`);
  const speaker = computers[Math.floor(rnd() * computers.length)]!;
  const lang: ChatLang = rnd() < TELUGU_SHARE ? 'te' : 'en';
  return { speaker, body: pickChat(event, lang, recent, rnd), lang };
}
