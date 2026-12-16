# AI Trend Factory · Wan 2.2 Worker

This Worker proxies the public Hugging Face Gradio Space and streams its SSE response back to the browser. It does not run inference itself and does not need a Hugging Face token for the public Space.

## Deploy

1. Install Node.js and create a free Cloudflare account.
2. From this folder run:
   ```bash
   npm install
   npx wrangler login
   ```
3. Edit `wrangler.toml` and set `ALLOWED_ORIGINS` to the exact origin of your Vercel app (no path, no trailing slash).
4. Deploy:
   ```bash
   npx wrangler deploy
   ```
5. Copy the `https://...workers.dev` URL printed by Wrangler.
6. Add `NEXT_PUBLIC_WAN_WORKER_URL` to Vercel Environment Variables with that URL (no trailing slash), then redeploy the Next.js app.

Health check: `GET https://YOUR-WORKER.workers.dev/health`
Generation endpoint: `POST https://YOUR-WORKER.workers.dev/generate` (multipart fields: `image`, `params`).

The upstream Space is public and shared. Cold starts, queues, limits, and outages are possible. The current route is image-to-video and caps generation at about 4.5 seconds. Do not treat it as a guaranteed free production API.
