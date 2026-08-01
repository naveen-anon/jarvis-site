# Jarvis Site — Landing + Admin Panel (Cloudflare Workers)

Public marketing site for **Jarvis AI** + password-protected **admin panel** to publish
product updates. Everything runs on one Cloudflare Worker (static files + API + KV).

```
jarvis-site/
├── public/
│   ├── index.html           # Landing: Download APK, Features, Install, Updates
│   └── admin/index.html     # Admin: login, create / edit / delete updates
├── worker/src/index.js      # API routes
├── wrangler.toml
├── package.json
└── setup.sh                 # Optional guided setup
```

## Quick deploy

```bash
unzip jarvis-site.zip && cd jarvis-site
npm install
npx wrangler login

# KV
npx wrangler kv namespace create JARVIS_KV
npx wrangler kv namespace create JARVIS_KV --preview
# Paste id + preview_id into wrangler.toml

# Secrets (prompts for value, not stored in git)
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put ADMIN_TOKEN
# Tip: ADMIN_TOKEN=$(openssl rand -hex 32) then paste when prompted

npm run deploy
```

After deploy:

| URL | Purpose |
|-----|---------|
| `https://jarvis-site.<subdomain>.workers.dev/` | Public site |
| `https://jarvis-site.<subdomain>.workers.dev/admin/` | Admin panel |
| `https://…/api/updates` | Public JSON feed |
| `https://…/api/health` | Health check |

### Custom domain
Cloudflare Dashboard → Workers & Pages → **jarvis-site** → Settings → Domains & Routes  
→ Add `jarvis.yourdomain.com`.

## Admin usage

1. Open `/admin/`
2. Login with the password you set as `ADMIN_PASSWORD`
3. Publish **title + body + tag** → shows under **LATEST UPDATES** on the home page
4. Edit or Delete any post

Token flow: browser posts password → `/api/login` → receives `ADMIN_TOKEN` → stores in
`localStorage` → sends `Authorization: Bearer …` on write APIs.

## API

| Method | Path | Auth | Body |
|--------|------|------|------|
| GET | `/api/health` | no | — |
| GET | `/api/updates` | no | — |
| POST | `/api/login` | no | `{ "password": "…" }` |
| POST | `/api/updates` | Bearer | `{ "title", "body", "tag?" }` |
| PUT | `/api/updates/:id` | Bearer | `{ "title?", "body?", "tag?" }` |
| DELETE | `/api/updates/:id` | Bearer | — |

## Download APK buttons

All point to:

```text
https://github.com/naveen-anon/JarvisAI/releases/latest/download/app-debug.apk
```

Edit `public/index.html` if your release asset name changes.

## Local development

```bash
npm install
# For local secrets without Cloudflare:
# create .dev.vars with:
#   ADMIN_PASSWORD=devpass
#   ADMIN_TOKEN=devtoken123
npx wrangler dev
# http://127.0.0.1:8787
```

**Note:** Local `wrangler dev` needs valid KV ids in `wrangler.toml` (or use remote KV).

## Security

- Never commit `ADMIN_PASSWORD` / `ADMIN_TOKEN`
- Use long random `ADMIN_TOKEN` (`openssl rand -hex 32`)
- Optional hardening: Cloudflare Access in front of `/admin*`
- CORS is open (`*`) for the JSON API so the static admin page can call same origin easily

## Troubleshooting

| Problem | Fix |
|---------|-----|
| `REPLACE_WITH_YOUR_KV_ID` deploy error | Create KV and paste real ids into `wrangler.toml` |
| Login: `ADMIN_PASSWORD secret not set` | `npx wrangler secret put ADMIN_PASSWORD` then redeploy |
| Login: Wrong password | Secret value must match what you type in `/admin/` |
| Updates empty on site | Publish at least one post from admin; check `/api/updates` |
| Assets 404 | Ensure `public/index.html` exists; redeploy |
