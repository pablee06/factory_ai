# AI Trend Factory

Cloud-first web app for trend discovery, AI-assisted Reel scripts, multi-scene video generation, cloud rendering and **manual approval before Instagram publishing**.

## What is implemented

- Password-protected private dashboard.
- API settings page. Provider keys are encrypted with AES-256-GCM before being stored in Supabase; only connection status is returned to the browser.
- YouTube Data API search for recent, highly viewed videos.
- Google Trends related rising queries through SerpAPI.
- Gemini generates a German Reel concept, hook, caption, hashtags, voiceover text and scene prompts.
- FLUX.1 Schnell generates a vertical start image from the scene prompt through a server-side Vercel API route; the image is then passed to LTX 2.3 to create a short MP4 clip. No user image upload, Cloudflare Worker, or separate server is required.
- AI Reel Studio Cloud downloads authorized YouTube videos or direct public HTTPS MP4 links, transcribes them with faster-whisper, selects highlights with Gemini (or a local fallback), and renders up to eight vertical MP4 Reels with burned-in subtitles through FFmpeg.
- Video review and explicit approval step before Instagram publishing.
- Instagram Graph API Reels container creation and publishing.

## Important limitations (read before deploying)

- LTX 2.3 uses a shared public GPU Space. Availability, queue times and free access are not guaranteed.
- LTX 2.3 is configured for a short 2-second portrait clip at 512 × 768 as a conservative ZeroGPU default.
- Gemini writes voiceover text, but automatic voice synthesis is not connected in this release. The generated clip sequence and on-screen scene text are rendered; add a TTS provider in a later release for narrated audio.
- The LTX 2.3 storyboard/video-generation path is separate from AI Reel Studio Cloud: it does not provide complete multi-scene FFmpeg assembly or automatic voice synthesis. AI Reel Studio Cloud does provide FFmpeg-based Reel rendering, but its output is delivered as a temporary GitHub artifact rather than permanent video hosting. Instagram publishing still requires a publicly reachable HTTPS video URL.
- Instagram publishing requires a Professional account, Meta app setup, the correct publishing permissions, a valid access token and a reachable public HTTPS video URL. Meta may require app review for public use.
- YouTube/Google Trends results depend on the provider API's coverage and quotas. No trend score is fabricated when the provider does not supply one.
- The app is designed as a single-admin private workspace, not a multi-user SaaS product.

## Deploy (Vercel + Supabase)

### 1. Create Supabase database

1. Create a Supabase project.
2. Open **SQL Editor**.
3. Run the complete contents of `supabase/schema.sql`.
4. Copy the Project URL and the `service_role` key from Project Settings → API. Keep the service role key private.

### 2. Deploy to Vercel

1. Push this folder to a new GitHub repository.
2. Import that repository in Vercel.
3. Add these environment variables in Vercel → Project → Settings → Environment Variables:

| Variable | Value |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase Project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase service_role key |
| `HF_TOKEN` (optional) | Hugging Face read token; used server-side for the LTX Space when present |
| `ADMIN_PASSWORD` | A strong, unique admin password |
| `ENCRYPTION_KEY` | 64 hexadecimal characters (32 random bytes) |

Generate the encryption key with `openssl rand -hex 32` on any trusted terminal, or a password manager's secure random generator. Do not reuse the admin password as the encryption key.

4. Deploy. Open the Vercel URL and log in with `ADMIN_PASSWORD`.
5. Enter provider API keys in **API & Setup** inside the website. They are encrypted and saved in the Supabase `app_secrets` table.

### 3. Provider keys

| Provider | Required for | Where to create key |
|---|---|---|
| Google Gemini | Script and storyboard | https://aistudio.google.com/app/apikey |
| YouTube Data API v3 | YouTube trend discovery | https://console.cloud.google.com/apis/credentials |
| SerpAPI | Google Trends related queries | https://serpapi.com/manage-api-key |
| Hugging Face Spaces | FLUX image generation + LTX 2.3 image-to-video | Public shared GPU Spaces; no token required |
| Meta | Instagram Reels publishing | https://developers.facebook.com/ |

Gemini is required for script and scene-prompt generation. FLUX.1 Schnell creates the start image and LTX 2.3 animates it. YouTube and SerpAPI provide trend sources. Meta keys are only needed for Instagram publishing. AI Reel Studio Cloud uses the optional GitHub Actions `GEMINI_API_KEY` secret for highlight selection; without it, a free rule-based fallback is used.

### 4. Instagram setup

1. Convert the Instagram account to Business or Creator.
2. Create/configure a Meta developer app and add the Instagram API product.
3. Obtain a token with the relevant Instagram content publishing permissions.
4. Find the Instagram Professional Account ID and enter it as `META_IG_USER_ID`.
5. Enter the token as `META_ACCESS_TOKEN`.
6. Set `META_GRAPH_VERSION` to the currently supported Graph API version shown in Meta documentation.
7. Ensure the final MP4 URL is publicly reachable over HTTPS.

### 5. Production flow

1. Open **Trend Radar**, search a niche or topic.
2. Choose a trend and click **Reel-Idee**. Gemini saves a script and scene prompts.
3. In **Video Studio**, click **KI-Bild erstellen & animieren**. FLUX creates the start image through the Vercel backend from the scene prompt; you can edit the image and motion prompts.
4. The generated image is passed directly to LTX 2.3. Both public Spaces use shared GPU capacity, so queues and daily limits apply.
5. When a usable video URL is returned, review the result.
6. Instagram publishing is only available when the production has a publicly reachable video URL and the Meta connection is configured.

## Security notes

- Never put provider keys in frontend source code or `NEXT_PUBLIC_` variables.
- Never commit `.env` files.
- Supabase service-role access is used only by server routes. No public RLS policies are created.
- The session cookie is HTTP-only, secure in production and expires after 14 days.
- Set a strong `ADMIN_PASSWORD` and protect access to your Vercel/Supabase accounts with MFA.

## Local development

```bash
cp .env.example .env.local
# Fill all infrastructure values first
npm install
npm run dev
```

This app is deployed as a Node.js Next.js app on Vercel. Do not deploy the `app` folder as a static GitHub Pages site: the API routes and secret encryption require a server runtime.


## Video generation status

The LTX 2.3 path creates one short image-to-video clip and does not include automatic voice synthesis. Separately, AI Reel Studio Cloud includes an FFmpeg assembly pipeline and automatic subtitles for authorized YouTube downloads and direct public HTTPS MP4 links. A complete end-to-end publishing pipeline still requires provider availability, configuration and a successful live workflow test.

The public Hugging Face Space can be rate-limited, queued, sleeping or discontinued. This is an experimental free route, not a production SLA.

Supabase migration: run `supabase/schema.sql` once. Existing databases do not need a new migration for the LTX 2.3 integration; the existing `video_url` and `render_data` columns are reused. The legacy `agnes_video_id` column is left untouched for compatibility but is no longer used.


## AI Reel Studio Cloud (Version 1.3.0)

Das AI Reel Studio verarbeitet YouTube-Videos und direkte HTTPS-MP4-Downloadlinks über GitHub Actions. Es ist **kein lokaler Worker**, kein Python auf deinem PC und kein dauerhaft geöffneter Rechner erforderlich. GitHub startet für jeden Auftrag einen temporären Cloud-Rechner. Dieser lädt das Video herunter, erstellt mit Whisper ein Transkript, wählt passende Stellen mit Gemini (wenn `GEMINI_API_KEY` als GitHub Actions Secret gesetzt ist; andernfalls greift eine kostenlose Ersatzlogik), rendert MP4-Clips im Hochformat und brennt Untertitel ein.

### GitHub einrichten

1. Lade die Dateien aus dieser Version in dein bestehendes Repository hoch und committe sie.
2. Prüfe, dass `.github/workflows/reel-cloud.yml` im Repository liegt.
3. Öffne **Settings → Secrets and variables → Actions → New repository secret** und lege `GEMINI_API_KEY` mit deinem Gemini-Key an.
4. Erstelle unter GitHub **Settings → Developer settings → Personal access tokens → Fine-grained tokens** ein Token für genau dieses Repository. Gib **Actions: Read and write** sowie **Contents: Read-only**. Speichere das Token sicher.
5. Hinterlege in Vercel unter **Project → Settings → Environment Variables**:

| Variable | Wert |
|---|---|
| `GITHUB_ACTIONS_TOKEN` | Das Fine-grained GitHub-Token |
| `GITHUB_REPOSITORY_OWNER` | Dein GitHub-Benutzername oder die Organisation |
| `GITHUB_REPOSITORY_NAME` | Repository-Name, z. B. `factory_ai` |
| `GITHUB_REPOSITORY_BRANCH` | Branch mit dem Workflow, normalerweise `main` |
| `GITHUB_REEL_WORKFLOW` | `reel-cloud.yml` oder die numerische Workflow-ID |

6. Speichere die Variablen und löse in Vercel ein neues Deployment aus.
7. Öffne in GitHub **Actions** und kontrolliere, ob der Workflow **AI Reel Studio Cloud** angezeigt wird. Beim ersten Test kannst du ihn über **Run workflow** starten; dafür die drei Eingaben `job_id`, `video_url` und `clip_seconds` verwenden. Im normalen Betrieb startet die Website den Workflow automatisch.

### Ablauf

1. Im Trend Radar bei einem YouTube-Trend **Video in Reels schneiden** öffnen.
2. YouTube-Link oder direkten MP4-Downloadlink und Ziellänge wählen.
3. **Video analysieren & Reels erstellen** anklicken.
4. Die Website fragt den GitHub-Jobstatus ab.
5. Nach Abschluss das ZIP mit MP4-Reels, eingebrannten Untertiteln und `manifest.json` herunterladen.

### Kosten und Grenzen

- Die Verarbeitung verwendet GitHub-hosted Ubuntu Runner. Bei öffentlichen Repositories sind Standard-Runner in der Regel kostenlos; bei privaten Repositories gelten die Freikontingente und Abrechnungsregeln deines GitHub-Plans. Prüfe vor dem Betrieb die aktuellen GitHub Actions Limits.
- Gemini-Aufrufe nutzen das in GitHub Actions hinterlegte Secret `GEMINI_API_KEY` und unterliegen dem Gemini-Free-Kontingent. Ohne Secret greift die regelbasierte Ersatzlogik.
- Whisper `tiny` läuft auf der GitHub-VM. Verarbeitung dauert je nach Videolänge mehrere Minuten.
- GitHub speichert das Ergebnis-Artifact einen Tag. Lade es zeitnah herunter.
- Maximal zwei Stunden Videolänge und 2 GB Quelldatei; maximal acht Reels pro Auftrag.
- Der Download kann von YouTube blockiert werden. Als Alternative kann ein direkter HTTPS-MP4-Downloadlink eines Video-Hosts verwendet werden. Die Adresse muss öffentlich erreichbar sein und eine echte MP4-Datei liefern. Nur Videos verarbeiten, für die du die erforderlichen Nutzungsrechte besitzt.
- Die Cloud-Verarbeitung wurde als Code integriert, aber ein echter GitHub-Workflow-Lauf benötigt deine GitHub-/Vercel-Zugangsdaten und muss nach dem Einrichten getestet werden.


### YouTube-Download in GitHub Actions

YouTube kann Downloads von GitHub-Cloud-IP-Adressen mit einer Bot-Prüfung blockieren. Optional unterstützt der Worker dafür das GitHub-Actions-Secret `YOUTUBE_COOKIES` (Netscape-Cookies-Text). Der Cookie-Inhalt wird nur während des Jobs temporär in eine Datei geschrieben, nicht ausgegeben und nach dem Download gelöscht. Cookies sind sensible Anmeldedaten: niemals in den Quellcode, in normale Workflow-Inputs oder in Chat-Nachrichten kopieren. Ein Cookie-Secret garantiert keinen Erfolg, da YouTube auch Cloud-IP-Adressen unabhängig von Cookies blockieren kann. Ein direkter öffentlicher HTTPS-MP4-Link bleibt die zuverlässigere Alternative.


## Automatic image and video generation (Version 1.3.7)

The Video Studio generates a portrait 9:16 start image with FLUX.1 Schnell and animates it with LTX 2.3. Both Hugging Face calls now run server-side through Vercel API routes:

1. `/api/ai/image` calls the FLUX Space server-side and returns the generated image to the app.
2. `/api/ai/video` uploads that image to the official Lightricks LTX-2.3 Space and submits the `generate_video` job server-side.
3. `/api/ai/video/[eventId]` proxies the Gradio event stream through Vercel until the video is ready.
4. The app extracts the resulting video URL and saves it to the production record in Supabase.

The browser no longer imports `@gradio/client` or connects directly to the video Space. No Cloudflare Worker, self-hosted server, or manual image upload is required. The optional `HF_TOKEN` environment variable is used server-side for authenticated Space requests when configured. Both stages retain up to five attempts with increasing waits.

The LTX event-stream route allows up to 300 seconds. Vercel documents a 300-second Hobby limit when Fluid Compute is active (enabled by default on current projects). Without Fluid Compute, the function may time out earlier. See [Vercel Function limits](https://vercel.com/docs/functions/limitations).

**Free-tier caveat:** Hugging Face Spaces use shared GPU capacity. Queue times, daily quotas, availability and continued free access are not guaranteed. Vercel function limits also apply. This is a best-effort free setup, not unlimited GPU capacity.

### LTX diagnostics in Version 1.3.7

Each LTX run receives a diagnostic ID. The server checks the live Space `/config` endpoint and logs the detected `generate_video` API name and input count, then logs upload, queue, and each server-sent event without logging the image or prompt. If generation fails, copy the diagnostic ID from the app error and search Vercel Runtime Logs for `[LTX_DIAGNOSTIC]` and that ID. This distinguishes an input/schema rejection, queue failure, ZeroGPU error event, and stream/timeout failure.


### LTX MP4 delivery fix in Version 1.3.8

The LTX Gradio queue can return a raw temporary path such as `/tmp/gradio/...mp4` rather than a public URL. The browser now receives a same-origin Vercel proxy URL instead. The proxy validates the generated path, requests the file server-side with the optional `HF_TOKEN`, and streams the MP4 through a signed, shareable Vercel URL so browser playback and external publishing can access it without exposing the Hugging Face filesystem path. If the Space rejects the file path, Vercel logs `[LTX_DIAGNOSTIC]` with stage `file_proxy_candidate_failed` or `file_proxy_failed`.
