import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { requireAuth } from '@/lib/server';

export const runtime = 'nodejs';
export const maxDuration = 60;

const SPACE_URL = 'https://cbensimon-wan2-2-fp8da-aoti-preview2.hf.space';
const NEGATIVE = '色调艳丽, 过曝, 静态, 细节模糊不清, 字幕, 风格, 作品, 画作, 画面, 静止, 整体发灰, 最差质量, 低质量, JPEG压缩残留, 丑陋的, 残缺的, 多余的手指, 画得不好的手部, 画得不好的脸部, 畸形的, 毁容的, 形态畸形的肢体, 手指融合, 静止不动的画面, 杂乱的背景, 三条腿, 背景人很多, 倒着走';

function short(value: unknown, limit = 900): string {
  try { return (typeof value === 'string' ? value : JSON.stringify(value)).slice(0, limit); }
  catch { return String(value).slice(0, limit); }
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

    // Read the live Space schema so a changed Gradio UI/API signature is visible in Vercel logs.
    let schemaDiagnostic: Record<string, unknown> = { config: 'not_checked' };
    try {
      const configResponse = await fetch(`${SPACE_URL}/config`, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
      if (configResponse.ok) {
        const config: any = await configResponse.json();
        const dependencies = Array.isArray(config?.dependencies) ? config.dependencies : [];
        const dependency = dependencies.find((item: any) => item?.api_name === 'generate_video' || String(item?.api_name || '').includes('generate_video'));
        schemaDiagnostic = {
          config: 'ok',
          version: config?.version || null,
          apiName: dependency?.api_name || null,
          inputCount: Array.isArray(dependency?.inputs) ? dependency.inputs.length : null,
          expectedInputCount: 16,
          inputIds: Array.isArray(dependency?.inputs) ? dependency.inputs : null,
        };
      } else {
        schemaDiagnostic = { config: 'http_error', status: configResponse.status, body: short(await configResponse.text(), 400) };
      }
    } catch (error) {
      schemaDiagnostic = { config: 'unavailable', error: error instanceof Error ? error.message : String(error) };
    }
    console.info('[WAN_DIAGNOSTIC]', JSON.stringify({ diagnosticId, stage: 'schema', schemaDiagnostic }));

    const form = new FormData();
    const imageBuffer = imageBytes.buffer.slice(imageBytes.byteOffset, imageBytes.byteOffset + imageBytes.byteLength) as ArrayBuffer;
    form.append('files', new Blob([imageBuffer], { type: contentType }), `flux-startbild.${contentType.split('/')[1]}`);
    const uploadStarted = Date.now();
    const upload = await fetch(`${SPACE_URL}/gradio_api/upload`, {
      method: 'POST', body: form, cache: 'no-store', signal: AbortSignal.timeout(55000),
    });
    if (!upload.ok) {
      const detail = short(await upload.text(), 1000);
      console.error('[WAN_DIAGNOSTIC]', JSON.stringify({ diagnosticId, stage: 'upload', status: upload.status, detail }));
      throw new Error(`Hugging-Face-Bildübergabe fehlgeschlagen (HTTP ${upload.status}). ${detail}`);
    }
    const uploadedPaths = await upload.json() as string[];
    if (!Array.isArray(uploadedPaths) || !uploadedPaths[0]) {
      console.error('[WAN_DIAGNOSTIC]', JSON.stringify({ diagnosticId, stage: 'upload', status: upload.status, response: short(uploadedPaths) }));
      throw new Error(`Hugging Face hat nach dem Bild-Upload keinen Dateipfad geliefert. Antwort: ${short(uploadedPaths)}`);
    }

    const imagePath = uploadedPaths[0];
    const imageData = {
      path: imagePath, url: `${SPACE_URL}/gradio_api/file=${imagePath}`,
      orig_name: `flux-startbild.${contentType.split('/')[1]}`, size: imageBytes.length,
      mime_type: contentType, meta: { _type: 'gradio.FileData' },
    };
    // Input order is taken from the live Space UI: image, last image, prompt, steps,
    // negative prompt, duration, guidance 1/2, seed, randomize, quality, scheduler,
    // flow shift, frame multiplier, safe mode, display result.
    const data = [imageData, null, prompt, 6, NEGATIVE, 3.5, 1, 1, 42, true, 6, 'UniPCMultistep', 3, 16, false, true];
    console.info('[WAN_DIAGNOSTIC]', JSON.stringify({
      diagnosticId, stage: 'queue_request', uploadMs: Date.now() - uploadStarted,
      imageBytes: imageBytes.length, contentType, imagePath: short(imagePath, 240),
      parameterSummary: { inputCount: data.length, lastImage: null, steps: 6, durationSeconds: 3.5, guidanceScale: 1, guidanceScale2: 1, seed: 42, randomizeSeed: true, quality: 6, scheduler: 'UniPCMultistep', flowShift: 3, frameMultiplier: 16, safeMode: false, videoComponent: true },
      schemaDiagnostic,
    }));

    const queueStarted = Date.now();
    const queued = await fetch(`${SPACE_URL}/gradio_api/call/generate_video`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data }), cache: 'no-store', signal: AbortSignal.timeout(55000),
    });
    const queueText = await queued.text();
    if (!queued.ok) {
      console.error('[WAN_DIAGNOSTIC]', JSON.stringify({ diagnosticId, stage: 'queue', status: queued.status, durationMs: Date.now() - queueStarted, body: queueText.slice(0, 1400) }));
      throw new Error(`Wan konnte den Auftrag nicht annehmen (HTTP ${queued.status}). ${queueText.slice(0, 1000)}`);
    }
    let result: any;
    try { result = JSON.parse(queueText); }
    catch { throw new Error(`Wan lieferte eine ungültige Queue-Antwort (HTTP ${queued.status}): ${queueText.slice(0, 1000)}`); }
    if (!result?.event_id) {
      console.error('[WAN_DIAGNOSTIC]', JSON.stringify({ diagnosticId, stage: 'queue_no_event_id', status: queued.status, body: queueText.slice(0, 1400) }));
      throw new Error(`Hugging Face hat keine Wan-Job-ID zurückgegeben. Antwort: ${queueText.slice(0, 1000)}`);
    }
    console.info('[WAN_DIAGNOSTIC]', JSON.stringify({ diagnosticId, stage: 'queued', eventId: result.event_id, queueMs: Date.now() - queueStarted, rank: result.rank ?? null, queueSize: result.queue_size ?? null }));
    return NextResponse.json({ ok: true, eventId: result.event_id, diagnosticId, queue: { rank: result.rank ?? null, queueSize: result.queue_size ?? null } });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unbekannter Fehler beim Starten von Wan 2.2.';
    console.error('[WAN_DIAGNOSTIC]', JSON.stringify({ diagnosticId, stage: 'start_failed', message }));
    return NextResponse.json({ error: message, diagnosticId }, { status: message === 'Nicht angemeldet.' ? 401 : 502 });
  }
}
