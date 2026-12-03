# Apply the rate limit and security headers on the VPS (do this later, by hand)

Nothing here has been applied. These steps change **only the yeedigames.com site**. They never touch `yeediaimarket.com`.
Your live file `/etc/nginx/sites-available/yeedigames.com` was edited by certbot (HTTPS lines). **Do not overwrite it** with the repo copy:
you will add a few lines to it instead.

The files you will upload (from this repo, folder `deploy/jsk-rummy/`):

| Repo file | Goes to |
|---|---|
| `nginx/yeedigames-limits.conf` | `/etc/nginx/conf.d/yeedigames-limits.conf` |
| `nginx/yeedigames-security.conf` | `/etc/nginx/snippets/yeedigames-security.conf` |

## 1. Back up (on the VPS)

```bash
mkdir -p /root/nginx-backup-$(date +%F)
cp -a /etc/nginx/sites-available/yeedigames.com /root/nginx-backup-$(date +%F)/yeedigames.com
ls -la /root/nginx-backup-*/
```

## 2. Upload the two files (from your Windows PowerShell, in the project folder)

```powershell
scp .\deploy\jsk-rummy\nginx\yeedigames-limits.conf root@66.116.245.101:/etc/nginx/conf.d/yeedigames-limits.conf
scp .\deploy\jsk-rummy\nginx\yeedigames-security.conf root@66.116.245.101:/etc/nginx/snippets/yeedigames-security.conf
```

(If `/etc/nginx/snippets` does not exist: `mkdir -p /etc/nginx/snippets` on the VPS first.)

## 3. Edit the live site file (on the VPS)

```bash
nano /etc/nginx/sites-available/yeedigames.com
```

Do these three things in **both** `server { ... }` blocks that serve the site (the `listen 443 ssl` one is the important one; the `listen 80` one may only redirect):

1. Just under `server_name ...;` add: `include /etc/nginx/snippets/yeedigames-security.conf;`
2. Before the existing `location / {` add this block (it caches the built files; the include repeats the headers because a location with its own `add_header` does not inherit them):

   ```nginx
       location /assets/ {
           proxy_pass http://127.0.0.1:3100;
           proxy_http_version 1.1;
           proxy_set_header Host $host;
           proxy_set_header X-Real-IP $remote_addr;
           proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
           proxy_set_header X-Forwarded-Proto $scheme;
           expires 1y;
           add_header Cache-Control "public, immutable" always;
           include /etc/nginx/snippets/yeedigames-security.conf;
       }
   ```
3. Inside the existing `location / {` add these two lines at the top: `limit_req zone=yeedigames_ip burst=40 nodelay;` and `limit_req_status 429;`

Leave every `ssl_certificate`, `listen`, certbot and redirect line as it is. Make sure `proxy_set_header X-Real-IP $remote_addr;` is present in `location /` (the app uses it for the webhook limit).

## 4. Test, then reload

```bash
nginx -t
```

It must say `syntax is ok` and `test is successful`. **If it does not, go straight to the rollback below. Do not reload.**

```bash
systemctl reload nginx
```

## 5. Check

```bash
curl -sI https://yeedigames.com/ | grep -iE "^(HTTP|strict-transport|x-frame|x-content-type|referrer-policy|permissions-policy|content-security-policy-report-only)"
curl -sI https://yeedigames.com/assets/ | head -3
curl -s -o /dev/null -w "%{http_code}\n" https://yeedigames.com/rummy
curl -s -o /dev/null -w "yeediaimarket %{http_code}\n" https://yeediaimarket.com/
```

Expect `HTTP/2 200`, the five security headers plus `Content-Security-Policy-Report-Only`, and 200 from both sites.
Then open https://yeedigames.com in a browser, sign in, open a Rummy table and the Aviator and Roulette pages. In the browser console look for lines starting
`[Report Only] Refused to ...`: they only list what the policy **would** block. Tell me what you see; I will adjust the policy. When a week of normal play is clean,
change `Content-Security-Policy-Report-Only` to `Content-Security-Policy` in `/etc/nginx/snippets/yeedigames-security.conf`, run `nginx -t`, reload.

## Rollback (if `nginx -t` fails, or the site misbehaves)

```bash
cp -a /root/nginx-backup-<DATE>/yeedigames.com /etc/nginx/sites-available/yeedigames.com
rm -f /etc/nginx/conf.d/yeedigames-limits.conf /etc/nginx/snippets/yeedigames-security.conf
nginx -t && systemctl reload nginx
curl -s -o /dev/null -w "%{http_code}\n" https://yeedigames.com/
```

(Replace `<DATE>` with the folder name printed in step 1.) If `nginx -t` fails and you have not reloaded yet, the running site is still unchanged; fixing the file or restoring the backup is enough.

## What the limits do

* **Nginx:** each visitor address may make 20 requests a second (a burst of 40 is allowed). Above that, the visitor gets HTTP 429. Built files in `/assets/` are not limited.
* **The app (already in the code, no Nginx step):** chat 5 per 10 s, joining a table 10 per minute, game actions 10 per second, daily reward 5 per minute,
  payment and withdraw requests 3 per minute (they stay switched off), webhook 60 per minute per address. Message shown: "Too many requests, wait a moment."
