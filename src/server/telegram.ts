// Sends a Telegram message when TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are set in .env (both optional: without them nothing is sent and nothing fails).
// The token is never logged or returned.
export const telegramConfigured = (env: Record<string, string | undefined> = process.env) => Boolean(env['TELEGRAM_BOT_TOKEN'] && env['TELEGRAM_CHAT_ID']);
export async function sendTelegram(text: string, env: Record<string, string | undefined> = process.env, doFetch: typeof fetch = fetch): Promise<boolean> {
  const token = env['TELEGRAM_BOT_TOKEN']; const chat = env['TELEGRAM_CHAT_ID'];
  if (!token || !chat) return false;
  try {
    const r = await doFetch(`https://api.telegram.org/bot${token}/sendMessage`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: chat, text: text.slice(0, 3500), disable_web_page_preview: true }), signal: AbortSignal.timeout(8000) });
    return r.ok;
  } catch { return false; }
}
