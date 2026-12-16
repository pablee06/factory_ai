import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { requireAuth } from '@/lib/server';
import { Client, handle_file } from '@gradio/client';

export const runtime = 'nodejs';
export const maxDuration = 60;

const SPACE_URL = 'https://lightricks-ltx-2-3.hf.space';

function short(value: unknown, limit = 1200): string {
  try { return (typeof value === 'string' ? value : JSON.stringify(value)).slice(0, limit); }
  catch { return String(value).slice(0, limit); }
}

function hfHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = { ...extra };
  const token = process.env.HF_TOKEN?.trim();
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

export async function POST(request: Request) {
  const diagnosticId = randomUUID();
  try {
    await requireAuth();
    const body = await request.json();
    const imageBase64 = String(body?.imageBase64 || '').replace(/^data:image\/[^;]+;base64,/i, '');
    const prompt = String(body?.prompt || '').trim().slice(0, 4000);
    const contentType = String(body?.contentType || 'image/png');
    if (!imageBase64) return NextResponse.json({ error: 'Das FLUX-Bild fehlt.', diagnosticId }, { status: 400 });
    if (!prompt) return NextResponse.json({ error: 'Der Bewegungs-Prompt fehlt.', diagnosticId }, { status: 400 });
    if (!/^image\/(png|jpeg|webp)$/i.test(contentType)) return NextResponse.json({ error: 'Ungültiges Bildformat.', diagnosticId }, { status: 400 });

    const imageBytes = Buffer.from(imageBase64, 'base64');
    if (!imageBytes.length || imageBytes.length > 3 * 1024 * 1024) {
      return NextResponse.json({ error: `Das Startbild ist leer oder größer als 3 MB (Bytes: ${imageBytes.length}).`, diagnosticId }, { status: 413 });
    }

    const configStarted = Date.now();
    const configResponse = await fetch(`${SPACE_URL}/config`, {
      headers: hfHeaders(), cache: 'no-store', signal: AbortSignal.timeout(10000),
    });
    if (!configResponse.ok) {
      const detail = short(await configResponse.text(), 800);
      console.error('[LTX_DIAGNOSTIC]', JSON.stringify({ diagnosticId, stage: 'config_failed', status: configResponse.status, detail, elapsedMs: Date.now() - configStarted }));
      throw new Error(`LTX-Space-Konfiguration nicht erreichbar (HTTP ${configResponse.status}). ${detail}`);
    }
    const config: any = await configResponse.json();
    const dependencies = Array.isArray(config?.dependencies) ? config.dependencies : [];
    const dependency = dependencies.find((item: any) => item?.api_name === 'generate_video' || String(item?.api_name || '').includes('generate_video'));
    const inputCount = Array.isArray(dependency?.inputs) ? dependency.inputs.length : null;
    const schemaDiagnostic = {
      config: 'ok', version: config?.version || null, apiName: dependency?.api_name || null,
      inputCount, expectedInputCount: 8,
      inputIds: Array.isArray(dependency?.inputs) ? dependency.inputs : null,
    };
    console.info('[LTX_DIAGNOSTIC]', JSON.stringify({ diagnosticId, stage: 'schema', schemaDiagnostic, configMs: Date.now() - configStarted }));
    if (!dependency || inputCount !== 8) {
      throw new Error(`Unerwartetes LTX-API-Schema. Erwartet wurden 8 Eingaben für generate_video, gefunden: ${inputCount ?? 'kein Endpunkt'}.`);
    }

    // Use the official Gradio JS client instead of manually splitting queue
    // submission and event-stream polling across separate Vercel requests.
    // The client maintains Gradio's session_hash and queue protocol itself.
    const token = process.env.HF_TOKEN?.trim();
    if (token && !token.startsWith('hf_')) {
      throw new Error('HF_TOKEN hat ein ungültiges Format. Hugging-Face-Tokens müssen mit "hf_" beginnen.');
    }
    const clientStarted = Date.now();
    // @gradio/client 1.16.0 types hf_token as the template literal `hf_${string}`.
    // Validate the runtime value above before narrowing it for TypeScript.
    const app = await Client.connect(
      SPACE_URL,
      token ? { hf_token: token as `hf_${string}` } : {},
    );
    const imageBlob = new Blob([imageBytes], { type: contentType });
    const imageFile = handle_file(imageBlob);
    console.info('[LTX_DIAGNOSTIC]', JSON.stringify({
      diagnosticId, stage: 'client_connected', connectMs: Date.now() - clientStarted,
      authenticated: Boolean(token), apiName: '/generate_video', inputCount: 8,
    }));

    const generationStarted = Date.now();
    const result: any = await app.predict('/generate_video', [
      imageFile, prompt, 2, false, 42, true, 768, 512,
    ]);
    console.info('[LTX_DIAGNOSTIC]', JSON.stringify({
      diagnosticId, stage: 'generation_complete', generationMs: Date.now() - generationStarted,
      resultSummary: short(result?.data, 1800),
    }));

    const first = Array.isArray(result?.data) ? result.data[0] : result?.data;
    const candidate = first?.video || first;
    let resultPath = typeof candidate === 'string'
      ? candidate
      : String(candidate?.path || candidate?.url || '');
    if (!resultPath) {
      throw new Error(`LTX hat die Generierung beendet, aber keinen Videopfad zurückgegeben: ${short(result, 1200)}`);
    }
    if (/^https?:\/\//i.test(resultPath)) {
      const remote = new URL(resultPath);
      if (remote.hostname.endsWith('hf.space') && remote.pathname.includes('/gradio_api/file=')) {
        resultPath = decodeURIComponent(remote.pathname.split('/gradio_api/file=')[1] || '');
      }
    }
    if (resultPath.startsWith('/gradio_api/file=')) resultPath = resultPath.slice('/gradio_api/file='.length);
    if (!resultPath.startsWith('/') && !/^https?:\/\//i.test(resultPath)) resultPath = `/${resultPath}`;
    if (!/^\/tmp\/gradio\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9_.-]+\.mp4$/.test(resultPath)) {
      if (/^https?:\/\//i.test(resultPath)) {
        return NextResponse.json({ ok: true, videoUrl: resultPath, diagnosticId });
      }
      throw new Error(`LTX lieferte einen unerwarteten Videopfad: ${short(resultPath, 500)}`);
    }

    return NextResponse.json({ ok: true, path: resultPath, diagnosticId });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unbekannter Fehler beim Starten von LTX-2.3.';
    console.error('[LTX_DIAGNOSTIC]', JSON.stringify({ diagnosticId, stage: 'start_failed', message }));
    return NextResponse.json({ error: message, diagnosticId }, { status: message === 'Nicht angemeldet.' ? 401 : 502 });
  }
}
