#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

echo "==> Installing wrangler (local)..."
npm install

echo "==> Cloudflare login (browser)..."
npx wrangler login

echo "==> Creating KV namespaces..."
echo "--- Production KV ---"
npx wrangler kv namespace create JARVIS_KV || true
echo "--- Preview KV ---"
npx wrangler kv namespace create JARVIS_KV --preview || true

echo ""
echo "Copy the id / preview_id into wrangler.toml (JARVIS_KV section)."
echo "Then run:"
echo "  npx wrangler secret put ADMIN_PASSWORD"
echo "  npx wrangler secret put ADMIN_TOKEN   # e.g. openssl rand -hex 32"
echo "  npm run deploy"
