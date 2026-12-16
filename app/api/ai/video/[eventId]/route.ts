import { NextResponse } from 'next/server';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { requireAuth } from '@/lib/server';

export const runtime = 'nodejs';
export const maxDuration = 300;

const SPACE_URL = 'https://lightricks-ltx-2-3.hf.space';

function hfHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = { Accept: 'text/event-stream', ...extra };
  const token = process.env.HF_TOKEN?.trim();
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

export async function GET(request: Request, { params }: { params: { eventId: string } }) {
  const eventId = String(params.eventId || 'unknown');
  const requestUrl = new URL(request.url);
  const diagnosticId = requestUrl.searchParams.get('diagnosticId') || eventId;
  try {
    if (!/^[a-zA-Z0-9_-]{6,160}$/.test(eventId)) {
      return NextResponse.json({ error: 'Ungültige LTX-Job-ID.' }, { status: 400 });
    }

    // The old split queue/SSE flow lost Gradio's session and produced
    // "404: Not Found". New generations now run end-to-end through
    // @gradio/client in POST /api/ai/video. This GET route is only for MP4 delivery.
    if (requestUrl.searchParams.get('download') !== '1') {
      return NextResponse.json({
        error: 'Der alte LTX-SSE-Abruf ist deaktiviert. Bitte die aktuelle Video-Generierung verwenden.',
        diagnosticId,
      }, { status: 410 });
    }

    const filePath = requestUrl.searchParams.get('path') || '';
    const signature = requestUrl.searchParams.get('sig') || '';
    if (!/^\/tmp\/gradio\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9_.-]+\.mp4$/.test(filePath) || filePath.includes('..')) {
      return NextResponse.json({ error: 'Ungültiger LTX-Dateipfad.' }, { status: 400 });
    }
    const signingSecret = process.env.ADMIN_PASSWORD || process.env.ENCRYPTION_KEY || '';
    if (!signingSecret || !/^[a-f0-9]{64}$/i.test(signature)) {
      return NextResponse.json({ error: 'Der Video-Link ist ungültig oder abgelaufen.' }, { status: 403 });
    }
    const expected = createHmac('sha256', signingSecret).update(`${eventId}:${filePath}`).digest('hex');
    const suppliedBuffer = Buffer.from(signature, 'hex');
    const expectedBuffer = Buffer.from(expected, 'hex');
    if (suppliedBuffer.length !== expectedBuffer.length || !timingSafeEqual(suppliedBuffer, expectedBuffer)) {
      return NextResponse.json({ error: 'Der Video-Link ist ungültig oder abgelaufen.' }, { status: 403 });
    }

    const token = process.env.HF_TOKEN?.trim();
    const headers: Record<string, string> = { Accept: 'video/mp4, application/octet-stream, */*' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const encodedPath = filePath.split('/').map((part, index) => index === 0 ? '' : encodeURIComponent(part)).join('/');
    const candidates = [
      `${SPACE_URL}/gradio_api/file=${filePath}`,
      `${SPACE_URL}/gradio_api/file=${encodedPath}`,
      `${SPACE_URL}/file=${filePath}`,
    ];
    let fileResponse: Response | null = null;
    let lastDetail = '';
    for (const url of candidates) {
      const candidate = await fetch(url, { headers, cache: 'no-store', redirect: 'follow', signal: AbortSignal.timeout(60000) });
      const candidateType = candidate.headers.get('content-type') || '';
      if (candidate.ok && candidate.body && (candidateType.startsWith('video/') || candidateType.includes('octet-stream'))) {
        fileResponse = candidate;
        break;
      }
      lastDetail = `${candidate.status} ${candidate.statusText} (${candidateType}): ${(await candidate.text()).slice(0, 500)}`;
      console.warn('[LTX_DIAGNOSTIC]', JSON.stringify({ diagnosticId, stage: 'file_proxy_candidate_failed', status: candidate.status, url: url.replace(SPACE_URL, '') }));
    }
    if (!fileResponse?.body) {
      console.error('[LTX_DIAGNOSTIC]', JSON.stringify({ diagnosticId, stage: 'file_proxy_failed', filePath, detail: lastDetail }));
      return NextResponse.json({ error: `LTX hat den Clip erzeugt, aber Hugging Face stellt die MP4-Datei nicht bereit. ${lastDetail}`, diagnosticId }, { status: 502 });
    }
    console.info('[LTX_DIAGNOSTIC]', JSON.stringify({ diagnosticId, stage: 'file_proxy_open', contentType: fileResponse.headers.get('content-type'), contentLength: fileResponse.headers.get('content-length') }));
    return new Response(fileResponse.body, {
      status: 200,
      headers: {
        'Content-Type': fileResponse.headers.get('content-type') || 'video/mp4',
        'Content-Disposition': 'inline; filename="ai-trend-factory-ltx-video.mp4"',
        'Cache-Control': 'private, max-age=300',
        ...(fileResponse.headers.get('content-length') ? { 'Content-Length': fileResponse.headers.get('content-length')! } : {}),
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unbekannter Fehler beim Abrufen der LTX-Datei.';
    console.error('[LTX_DIAGNOSTIC]', JSON.stringify({ diagnosticId, stage: 'file_route_failed', message }));
    return NextResponse.json({ error: message, diagnosticId }, { status: 502 });
  }
}

export async function POST(request: Request, { params }: { params: { eventId: string } }) {
  try {
    await requireAuth();
    const eventId = String(params.eventId || '');
    if (!/^[a-zA-Z0-9_-]{6,160}$/.test(eventId)) return NextResponse.json({ error: 'Ungültige LTX-Job-ID.' }, { status: 400 });
    const body = await request.json();
    const filePath = String(body?.path || '');
    if (!/^\/tmp\/gradio\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9_.-]+\.mp4$/.test(filePath) || filePath.includes('..')) {
      return NextResponse.json({ error: 'Ungültiger LTX-Dateipfad.' }, { status: 400 });
    }
    const signingSecret = process.env.ADMIN_PASSWORD || process.env.ENCRYPTION_KEY || '';
    if (!signingSecret) return NextResponse.json({ error: 'Für sichere Video-Links fehlt ADMIN_PASSWORD oder ENCRYPTION_KEY.' }, { status: 500 });
    const signature = createHmac('sha256', signingSecret).update(`${eventId}:${filePath}`).digest('hex');
    const origin = new URL(request.url).origin;
    const videoUrl = `${origin}/api/ai/video/${encodeURIComponent(eventId)}?download=1&path=${encodeURIComponent(filePath)}&sig=${signature}`;
    return NextResponse.json({ ok: true, videoUrl });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Video-Link konnte nicht erstellt werden.';
    return NextResponse.json({ error: message }, { status: message === 'Nicht angemeldet.' ? 401 : 400 });
  }
}
