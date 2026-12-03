// Server only. The chat bad-word filter: the list comes from chat_filter_words (edited in Admin > Social); if that table does not exist yet the built-in list is used.
import { DEFAULT_BAD_WORDS, filterText } from './policy';
import { sdb } from './social.server';

let cache: { at: number; words: string[] } | null = null;
export function resetWordCache() { cache = null; }
export async function chatWords(): Promise<string[]> {
  if (cache && Date.now() - cache.at < 60_000) return cache.words;
  const r = await (await sdb()).from('chat_filter_words').select('word').limit(1000);
  const words = r.error ? [...DEFAULT_BAD_WORDS] : (r.data ?? []).map((x: any) => String(x.word));
  cache = { at: Date.now(), words }; return words;
}
/** The message with listed words masked. */
export async function filterChat(text: string): Promise<string> { return filterText(text, await chatWords()).text; }
