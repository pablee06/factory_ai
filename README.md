# AI Trend Factory

Cloud-first web app for trend discovery, AI-assisted Reel scripts, multi-scene video generation, cloud rendering and **manual approval before Instagram publishing**.

## What is implemented

- Password-protected private dashboard.
- API settings page. Provider keys are encrypted with AES-256-GCM before being stored in Supabase; only connection status is returned to the browser.
- YouTube Data API search for recent, highly viewed videos.
- Google Trends related rising queries through SerpAPI.
- Gemini 2.5 Flash generates a German Reel concept, hook, caption, hashtags, voiceover text and scene prompts.
- Agnes AI starts an asynchronous video generation job. The current implementation creates one clip.
- Video review and explicit approval step before Instagram publishing.
- Instagram Graph API Reels container creation and publishing.

## Important limitations (read before deploying)

- Agnes AI video generation is subject to the provider's current quotas and pricing. This is not a guaranteed free or unlimited video generator.
- The current Agnes AI integration submits one video-generation request and checks its status asynchronously. It does not yet provide a complete multi-scene editing pipeline.
- Gemini writes voiceover text, but automatic voice synthesis is not connected in this release. The generated clip sequence and on-screen scene text are rendered; add a TTS provider in a later release for narrated audio.
- A complete FFmpeg-based assembly and permanent video hosting pipeline is not included in this release. Instagram publishing requires a publicly reachable HTTPS video URL.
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
| Agnes AI | AI video generation | Create an API key in your Agnes AI account |
| Meta | Instagram Reels publishing | https://developers.facebook.com/ |

Gemini is required for script generation. Agnes AI is required to start video generation. YouTube and SerpAPI provide trend sources. Meta keys are only needed for Instagram publishing. A complete final-video editing pipeline is not included in this release.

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
3. In **Video Studio**, click **KI-Clip starten**. Agnes AI starts a video-generation job.
4. Click **Status prüfen** until the provider returns a result.
5. If a usable public video URL is returned, review the result.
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

This source currently uses Agnes AI for one asynchronous video-generation job. It does not contain a BigModel fallback, an FFmpeg assembly pipeline, automatic voice synthesis, or automatic subtitles. Those features must be implemented and tested before the application can be described as a complete automated Reel factory.

The Agnes AI quota and pricing can change. Check the provider's current terms before starting generation jobs.

Supabase migration: run `supabase/schema.sql` once, or add the `agnes_video_id` column if the existing database was created from an older schema:

```sql
alter table public.productions add column if not exists agnes_video_id text;
```


## Kostenloses AI Reel Studio (Version 1.1.7)

Für automatischen Video-Download, lokale Transkription, KI-Highlight-Auswahl und MP4-Reels liegt der Ordner `reel-worker` im Projekt. Auf einem Windows-PC Python 3.11 installieren, `reel-worker/START-REEL-WORKER.bat` starten und das Fenster geöffnet lassen. Danach im Trend Radar bei einem YouTube-Trend „Video in Reels schneiden“ öffnen und „Verbindung prüfen“ anklicken. Details stehen in `reel-worker/README-WINDOWS.txt`.

Die Videoverarbeitung läuft lokal und kostenlos mit yt-dlp, faster-whisper und FFmpeg. Die KI-Auswahl verwendet den hinterlegten Gemini-Key im kostenlosen Kontingent; wenn Gemini nicht erreichbar ist, wird eine lokale Ersatzlogik verwendet. Der PC muss während der Verarbeitung eingeschaltet bleiben. Downloads funktionieren nicht bei jedem YouTube-Video. Nur Inhalte bearbeiten, für die die nötigen Rechte vorliegen.
