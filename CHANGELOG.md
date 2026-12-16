# Changelog

## 1.3.11
- Hugging-Face-Token wird vor dem Type-Cast auf das erforderliche `hf_`-Präfix geprüft; der TypeScript-Buildfehler in `Client.connect` ist behoben.
- Veralteter, sitzungsgetrennter LTX-SSE-Abruf deaktiviert, der wiederholt `404: Not Found` zurückgab.
- LTX-Generierung läuft über eine zusammenhängende `@gradio/client`-Sitzung; der signierte MP4-Proxy bleibt erhalten.
- Sichtbare App-Version und `package.json` synchron auf 1.3.11 erhöht.

## 1.3.10
- TypeScript-Buildfehler bei `Client.connect` behoben: Der Hugging-Face-Token wird passend zur installierten `@gradio/client`-Typdefinition über `hf_token` übergeben.
- Sichtbare App-Version und `package.json` synchron auf 1.3.10 erhöht.

## 1.3.9
- LTX 2.3 wird jetzt über den offiziellen `@gradio/client` angesprochen.
- Bild-Upload, Queue-Session und Ergebnisabruf laufen in einem zusammenhängenden Backend-Aufruf statt über getrennte Vercel-Aufrufe.
- Das reduziert die Fehlerquelle der verlorenen Gradio-Queue-Session, die in den Logs als `404: Not Found` im SSE-Stream sichtbar war.
- Bestehender sicherer MP4-Proxy und die fünf Wiederholungsversuche bleiben erhalten.

## 1.3.8
- Fixed LTX video delivery: raw /tmp/gradio output paths are no longer exposed as browser URLs.
- Added a Vercel-side MP4 proxy with path validation, signed shareable URLs and multiple Gradio file endpoint fallbacks.
- Added diagnostics for failed file retrieval from the LTX Space.

# Changelog

## 1.3.7
- Wan 2.2 wurde als Videogenerator durch den offiziellen Lightricks LTX-2.3-Distilled-Hugging-Face-Space ersetzt.
- Die bestehende FLUX-Bildgenerierung bleibt erhalten und übergibt das Startbild automatisch an LTX.
- LTX-Aufruf nutzt den verifizierten Gradio-Endpunkt `generate_video` mit acht Eingaben.
- Kurzer vertikaler 9:16-Clip mit niedrigerer Auflösung als ZeroGPU-freundlicher Standard.
- HF_TOKEN wird serverseitig für Konfiguration, Upload, Queue und Ergebnisstream verwendet, sofern gesetzt.
- Diagnoseprotokolle auf `[LTX_DIAGNOSTIC]` umgestellt.
- Versionsnummer in Oberfläche und package.json auf 1.3.7 synchronisiert.

- Added a live Hugging Face Space `/config` schema check before LTX submission; records the detected API name and input count in Vercel logs.
- Added a per-request diagnostic ID and structured Vercel logs for image upload, parameter summary, queue response, SSE event names/payloads, upstream HTTP status and stream timing.
- Added upstream response-body details to non-2xx errors and included the diagnostic ID in UI errors so a failed run can be traced in Vercel logs.
- Kept the verified Wan parameter order and values, including `frame_multiplier: 16`; no speculative model-parameter changes.
- Synchronized the visible application version and package.json to 1.3.6.

## 1.3.5
- Confirmed and retained the Wan Space default frame multiplier of 16; the live Space source defines the allowed choices as 16, 32, 64 and 128.
- Improved handling of Gradio SSE error events that contain `data: null`, so the UI shows a useful diagnostic instead of `LTX-Fehler: null`.
- Synchronized the visible application version and package.json to 1.3.5.

## 1.3.4
- Moved Wan 2.2 image upload and job submission from the browser into authenticated Vercel API routes.
- Added a server-side Gradio event-stream proxy; the browser now communicates only with the app's own API for both FLUX and Wan generation.
- Added explicit upload, queue, event-stream and provider error messages; retained the existing five-attempt retry policy.
- Synchronized the visible application version and package.json to 1.3.4.

## 1.3.3
- Fixed FLUX image generation by moving the Hugging Face request to a server-side Vercel API route, avoiding browser CORS/network fetch failures.
- The generated image is transferred from the Vercel route to the existing Wan 2.2 flow without requiring a user upload, Cloudflare Worker, or separate server.

# 1.3.2
- Video Studio now generates its own 9:16 start image with the public FLUX.1 Schnell Space; no user image upload is required.
- The generated image is passed automatically to the public Wan 2.2 Space for animation.
- Added separate editable image and motion prompts, initialized from the Gemini-generated first scene.
- Added up to five retry attempts with increasing delays for both image and video generation.
- Removed the Cloudflare Worker directory and updated setup documentation to explain shared GPU quotas and free-tier limits.
- Synchronized visible app version and package.json to 1.3.2.

# 1.3.1

- Removed the Cloudflare Worker dependency from Wan 2.2 generation.
- Browser connects directly to the public Hugging Face Gradio Space through `@gradio/client`.
- Added up to five generation attempts with increasing delays for transient failures.
- Kept the public Space tokenless; HF_TOKEN is not sent to the browser and is not required by this Space.
- Updated the visible application version and package.json to 1.3.1.
- Documented that retries do not provide model fallback and that public ZeroGPU availability is not guaranteed.

# 1.2.0

- Optionales `YOUTUBE_COOKIES`-GitHub-Secret für YouTube-Downloads ergänzt.
- Cookie-Datei wird temporär mit eingeschränkten Dateirechten angelegt und nach dem Download gelöscht; Cookie-Inhalte werden nicht protokolliert oder als Artefakt gespeichert.
- Verständlichere Fehlermeldung bei YouTube-Bot-Prüfungen; direkter öffentlicher HTTPS-MP4-Link bleibt als Alternative verfügbar.
- Sichtbare App-Version und `package.json` synchron auf 1.2.0 erhöht.

# 1.1.9
- AI Reel Studio akzeptiert neben YouTube-Links auch direkte HTTPS-MP4-Downloadlinks.
- Direkte MP4-Dateien werden in der GitHub-Cloud geladen, geprüft (MP4-Signatur, öffentliche HTTPS-Quelle, Weiterleitungen, Größenlimit) und mit derselben Whisper-/Gemini-/FFmpeg-Pipeline verarbeitet.
- Oberfläche und Fehlermeldungen erklären beide unterstützten Videoquellen.
- GitHub-Workflow-Erkennung unterstützt jetzt sowohl den Workflow-Dateinamen als auch eine numerische Workflow-ID in `GITHUB_REEL_WORKFLOW`.
- Actions-Berechtigung des Workflows auf `write` gesetzt, damit Ergebnis-Artefakte hochgeladen werden können.
- Fallback-Auswahl verwendet Transkriptsegmente als Parameter statt einer globalen Variable.
- Sichtbare App-Version und `package.json` auf 1.1.9 synchronisiert.

# 1.1.7
- AI Reel Studio mit kostenlosem lokalem Windows-Worker.
- Automatischer Video-Download per yt-dlp (soweit verfügbar und zulässig).
- Lokale Transkription mit faster-whisper, KI-Highlight-Auswahl über Gemini Free mit lokaler Ersatzlogik.
- Automatische 9:16-MP4-Erstellung mit eingebrannten Untertiteln via FFmpeg.
- Worker-Setup-Skript und Windows-Anleitung ergänzt.

## 1.1.4
- Gemini-Anfragen werden bei temporären Überlastungs- und Serverfehlern automatisch bis zu dreimal versucht.
- Verständlichere Fehlermeldung, wenn Gemini trotz Wiederholungen nicht erreichbar ist.
- Trend-Suche sendet jede Suche mit einem Cache-Buster und zusätzlichen No-Cache-Headern.
- Google-Trends-bezogene Suchanfragen werden auf die letzten sieben Tage begrenzt und klar dem eingegebenen Suchbegriff zugeordnet.
- Suchergebnisse zeigen eine Bestätigung, für welchen Begriff sie neu geladen wurden.

## 1.1.3
- Gemini auf `models/gemini-3.5-flash-lite` umgestellt.
- Wechsel von `generateContent` auf die Gemini Interactions API (`/v1/interactions`).
- JSON-Ausgabe aus den `model_output`-Schritten der Interactions API auslesen und robust parsen.

# Changelog

## 1.1.1
- Synchronized the application footer and `package.json` version.
- Made the overview API-connection denominator derive from the configured API fields.
- Removed obsolete Replicate and Shotstack setup references from the documentation.
- Corrected documentation so it matches the current implementation and does not claim unsupported BigModel, FFmpeg, TTS, or subtitle functionality.

## 1.1.2
- Trend-Suche verwendet jetzt YouTube-Relevanz statt View-Count-Sortierung, damit unterschiedliche Suchbegriffe unterschiedliche Treffer liefern.
- Deutschland und deutsche Relevanz als Suchregion/-sprache gesetzt.
- Ergebnisse werden nicht serverseitig zwischengespeichert; Suchbegriff wird validiert und alte Treffer vor einer neuen Suche entfernt.
- Anbieterfehler werden getrennt behandelt, damit ein ausgefallener Trend-Anbieter die Ergebnisse des anderen nicht verwirft.


## 1.1.5
- Trend-Suche verwendet jetzt die ausgewählte Nische zusammen mit dem optionalen Suchbegriff.
- Leeres Suchfeld ist erlaubt; die Nische allein startet eine Suche.
- Videolänge und Stil bleiben Einstellungen für die anschließende Reel-Idee und werden nicht fälschlich als Trend-Suchfilter behandelt.


## 1.1.6
- Add a browser-based video cutter to YouTube trend cards.
- Users can select an authorized local video file and split it into 30, 45, or 60-second vertical 9:16 WebM clips.
- Processing stays in the browser; clips can be downloaded individually.
- YouTube API links are not downloaded automatically because the Data API does not provide video files.

## 1.1.8 - Cloud Reel Studio

- Replaced the browser-to-localhost Reel Worker connection with a GitHub Actions cloud workflow.
- Added authenticated server routes to dispatch cloud jobs, check their status, and stream result archives.
- Added a cloud processing script using yt-dlp, faster-whisper, Gemini 3.5 Flash Lite (optional GitHub secret), and FFmpeg.
- Reels are delivered as an MP4 ZIP artifact with subtitles and a JSON manifest; GitHub artifact retention is one day.
- Updated the visible application version and package.json to 1.1.8.
- Local Windows worker is no longer required for the Reel Studio.


## 1.3.0
- Replace the deprecated Agnes AI clip workflow with Wan 2.2 image-to-video via a public Hugging Face Space.
- Add image upload and editable motion prompt to production cards.
- Add a Cloudflare Worker streaming proxy so video generation does not occupy a Vercel Function for the full inference time.
- Save completed Wan video URLs to the production record for review and approval.
- Keep the existing AI Reel Studio Cloud workflow unchanged.
- Note: Wan 2.2 currently produces short image animations (up to about 4.5 seconds), not full 30–60 second text-to-video Reels.
