import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { requireAuth } from '@/lib/server';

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

    const form = new FormData();
    const imageBuffer = imageBytes.buffer.slice(imageBytes.byteOffset, imageBytes.byteOffset + imageBytes.byteLength) as ArrayBuffer;
    const extension = contentType.split('/')[1] === 'jpeg' ? 'jpg' : contentType.split('/')[1];
    form.append('files', new Blob([imageBuffer], { type: contentType }), `flux-startbild.${extension}`);
    const uploadStarted = Date.now();
    const upload = await fetch(`${SPACE_URL}/gradio_api/upload`, {
      method: 'POST', headers: hfHeaders(), body: form, cache: 'no-store', signal: AbortSignal.timeout(45000),
    });
    if (!upload.ok) {
      const detail = short(await upload.text(), 1000);
      console.error('[LTX_DIAGNOSTIC]', JSON.stringify({ diagnosticId, stage: 'upload_failed', status: upload.status, detail }));
      throw new Error(`LTX-Bildübergabe fehlgeschlagen (HTTP ${upload.status}). ${detail}`);
    }
    const uploadedPaths = await upload.json() as string[];
    if (!Array.isArray(uploadedPaths) || !uploadedPaths[0]) {
      throw new Error(`LTX hat nach dem Bild-Upload keinen Dateipfad geliefert: ${short(uploadedPaths)}`);
    }

    const imagePath = uploadedPaths[0];
    const imageData = {
      path: imagePath,
      url: `${SPACE_URL}/gradio_api/file=${imagePath}`,
      orig_name: `flux-startbild.${extension}`,
      size: imageBytes.length,
      mime_type: contentType,
      meta: { _type: 'gradio.FileData' },
    };
    // Lightricks/LTX-2-3 app.py registers generate_video with these 8 inputs:
    // image, prompt, duration, enhance_prompt, seed, randomize_seed, height, width.
    // Low-res portrait output and a short clip are intentional for ZeroGPU reliability.
    const data = [imageData, prompt, 2, false, 42, true, 768, 512];
    console.info('[LTX_DIAGNOSTIC]', JSON.stringify({
      diagnosticId, stage: 'queue_request', uploadMs: Date.now() - uploadStarted,
      imageBytes: imageBytes.length, contentType, imagePath: short(imagePath, 240),
      parameterSummary: { inputCount: data.length, durationSeconds: 2, enhancePrompt: false, randomizeSeed: true, height: 768, width: 512, aspectRatio: '9:16', resolution: 'low' },
      authenticated: Boolean(process.env.HF_TOKEN), schemaDiagnostic,
    }));

    const queueStarted = Date.now();
    const queued = await fetch(`${SPACE_URL}/gradio_api/call/generate_video`, {
      method: 'POST', headers: hfHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ data }), cache: 'no-store', signal: AbortSignal.timeout(45000),
    });
    const queueText = await queued.text();
    if (!queued.ok) {
      console.error('[LTX_DIAGNOSTIC]', JSON.stringify({ diagnosticId, stage: 'queue_failed', status: queued.status, durationMs: Date.now() - queueStarted, body: queueText.slice(0, 1600) }));
      throw new Error(`LTX konnte den Auftrag nicht annehmen (HTTP ${queued.status}). ${queueText.slice(0, 1100)}`);
    }
    let result: any;
    try { result = JSON.parse(queueText); }
    catch { throw new Error(`LTX lieferte eine ungültige Queue-Antwort (HTTP ${queued.status}): ${queueText.slice(0, 1000)}`); }
    if (!result?.event_id) {
      console.error('[LTX_DIAGNOSTIC]', JSON.stringify({ diagnosticId, stage: 'queue_no_event_id', status: queued.status, body: queueText.slice(0, 1600) }));
      throw new Error(`LTX hat keine Job-ID zurückgegeben: ${queueText.slice(0, 1000)}`);
    }
    console.info('[LTX_DIAGNOSTIC]', JSON.stringify({ diagnosticId, stage: 'queued', eventId: result.event_id, queueMs: Date.now() - queueStarted, rank: result.rank ?? null, queueSize: result.queue_size ?? null }));
    return NextResponse.json({ ok: true, eventId: result.event_id, diagnosticId, queue: { rank: result.rank ?? null, queueSize: result.queue_size ?? null } });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unbekannter Fehler beim Starten von LTX-2.3.';
    console.error('[LTX_DIAGNOSTIC]', JSON.stringify({ diagnosticId, stage: 'start_failed', message }));
    return NextResponse.json({ error: message, diagnosticId }, { status: message === 'Nicht angemeldet.' ? 401 : 502 });
  }
}
