# Telegram alerts (optional)

The background worker (`pm2` app `jsk-worker`) can send you a Telegram message when:

* the site health check fails twice in a row (it opens `http://127.0.0.1:3100/api/health` every minute),
* a worker task fails 5 times in a row,
* there are more than 50 server errors in 10 minutes.

The same alert is not repeated for 30 minutes. When the site is back, you get one "OK again" message.
Without the two settings below nothing is sent and nothing breaks.

## 1. Create the bot (2 minutes, on your phone or in Telegram Desktop)

1. Open Telegram and search for **@BotFather** (the one with the blue tick). Open it and press **Start**.
2. Send the message `/newbot`.
3. BotFather asks for a **name** (shown in chats), for example `JSK Alerts`. Send it.
4. BotFather asks for a **username**; it must end in `bot`, for example `jsk_alerts_yourname_bot`. Send it.
5. BotFather replies with a line **"Use this token to access the HTTP API:"** and a long text like `123456789:AA...`. That is your **bot token**. It is a password: do not post it anywhere.

## 2. Find your chat id

1. In Telegram, search for the bot you just made (by its username) and press **Start**. Send it any message, for example `hello`.
2. On your computer open this address in a browser, replacing `<TOKEN>` with your token (keep the word `bot` before it):
   `https://api.telegram.org/bot<TOKEN>/getUpdates`
3. In the answer, find `"chat":{"id":123456789,...}`. That number is your **chat id**. (If the answer is empty, send the bot another message and reload.)

For a group instead of a private chat: add the bot to the group, send a message in the group, and use the id from `getUpdates` (group ids start with `-`).

## 3. Put both values in `.env` on the VPS

Connect with SSH and edit the file (the app folder is the one that contains `.env`):

```bash
nano /var/www/jsk-rummy/.env
```

Add two lines (no quotes, no spaces around `=`), save with Ctrl+O, Enter, leave with Ctrl+X:

```
TELEGRAM_BOT_TOKEN=123456789:AA...your-token...
TELEGRAM_CHAT_ID=123456789
```

Optional, only if the health address is different: `HEALTH_URL=http://127.0.0.1:3100/api/health`

## 4. Restart the worker and test

```bash
pm2 restart jsk-worker --update-env
pm2 logs jsk-worker --lines 20
```

To test quickly, stop the web app for 3 minutes (`pm2 stop jsk-rummy`), you should get the red message; then `pm2 start jsk-rummy` and you get the green one.
In the admin area, **Health** shows "Telegram alerts: on" when both values are set (it never shows the token).

> The folder `/var/www/jsk-rummy` is an example: use the folder where your `ecosystem.config.cjs` and `.env` are on the VPS (`pm2 describe jsk-rummy` shows it as "exec cwd").
