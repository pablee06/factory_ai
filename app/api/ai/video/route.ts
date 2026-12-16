import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/server';

export const runtime = 'nodejs';
export const maxDuration = 60;

const SPACE_URL = 'https://cbensimon-wan2-2-fp8da-aoti-preview2.hf.space';
const NEGATIVE = '色调艳丽, 过曝, 静态, 细节模糊不清, 字幕, 风格, 作品, 画作, 画面, 静止, 整体发灰, 最差质量, 低质量, JPEG压缩残留, 丑陋的, 残缺的, 多余的手指, 画得不好的手部, 画得不好的脸部, 畸形的, 毁容的, 形态畸形的肢体, 手指融合, 静止不动的画面, 杂乱的背景, 三条腿, 背景人很多, 倒着走';

export async function POST(request: Request) {
  try {
    await requireAuth();
    const body = await request.json();
    const imageBase64 = String(body?.imageBase64 || '').replace(/^data:image\/[^;]+;base64,/i, '');
    const prompt = String(body?.prompt || '').trim().slice(0, 4000);
    const contentType = String(body?.contentType || 'image/png');
    if (!imageBase64) return NextResponse.json({ error: 'Das FLUX-Bild fehlt.' }, { status: 400 });
    if (!prompt) return NextResponse.json({ error: 'Der Bewegungs-Prompt fehlt.' }, { status: 400 });
    if (!/^image\/(png|jpeg|webp)$/i.test(contentType)) return NextResponse.json({ error: 'Ungültiges Bildformat.' }, { status: 400 });

    const imageBytes = Buffer.from(imageBase64, 'base64');
    if (!imageBytes.length || imageBytes.length > 3 * 1024 * 1024) {
      return NextResponse.json({ error: 'Das Startbild ist leer oder größer als 3 MB.' }, { status: 413 });
    }

    const form = new FormData();
    const imageBuffer = imageBytes.buffer.slice(imageBytes.byteOffset, imageBytes.byteOffset + imageBytes.byteLength) as ArrayBuffer;
    form.append('files', new Blob([imageBuffer], { type: contentType }), `flux-startbild.${contentType.split('/')[1]}`);
    const upload = await fetch(`${SPACE_URL}/gradio_api/upload`, {
      method: 'POST', body: form, cache: 'no-store', signal: AbortSignal.timeout(55000),
    });
    if (!upload.ok) {
      const detail = (await upload.text()).slice(0, 500);
      throw new Error(`Hugging-Face-Bildübergabe fehlgeschlagen (HTTP ${upload.status}). ${detail}`);
    }
    const uploadedPaths = await upload.json() as string[];
    if (!Array.isArray(uploadedPaths) || !uploadedPaths[0]) {
      throw new Error('Hugging Face hat nach dem Bild-Upload keinen Dateipfad geliefert.');
    }

    const imagePath = uploadedPaths[0];
    const imageData = {
      path: imagePath, url: `${SPACE_URL}/gradio_api/file=${imagePath}`,
      orig_name: `flux-startbild.${contentType.split('/')[1]}`, size: imageBytes.length,
      mime_type: contentType, meta: { _type: 'gradio.FileData' },
    };
    const data = [
      imageData, null, prompt, 6, NEGATIVE, 3.5, 1, 1, 42, true, 6,
      'UniPCMultistep', 3, 16, false, true,
    ];
    const queued = await fetch(`${SPACE_URL}/gradio_api/call/generate_video`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data }), cache: 'no-store', signal: AbortSignal.timeout(55000),
    });
    if (!queued.ok) {
      const detail = (await queued.text()).slice(0, 700);
      throw new Error(`Wan konnte den Auftrag nicht annehmen (HTTP ${queued.status}). ${detail}`);
    }
    const result = await queued.json() as { event_id?: string };
    if (!result.event_id) throw new Error('Hugging Face hat keine Wan-Job-ID zurückgegeben.');
    return NextResponse.json({ ok: true, eventId: result.event_id });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unbekannter Fehler beim Starten von Wan 2.2.';
    return NextResponse.json({ error: message }, { status: message === 'Nicht angemeldet.' ? 401 : 502 });
  }
}
