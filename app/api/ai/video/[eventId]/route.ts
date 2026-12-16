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
  const requestedDiagnosticId = new URL(request.url).searchParams.get('diagnosticId') || eventId;
  const diagnosticId = /^[a-f0-9-]{12,64}$/i.test(requestedDiagnosticId) ? requestedDiagnosticId : eventId;
  try {
    if (!/^[a-zA-Z0-9_-]{6,160}$/.test(eventId)) {
      return NextResponse.json({ error: 'Ungültige LTX-Job-ID.' }, { status: 400 });
    }

    // Direct Gradio queue calls return the raw temporary path from the Python
    // function (for example /tmp/gradio/...mp4), not a browser-safe URL.
    // Proxy the file through Vercel so the browser never tries to open that
    // private filesystem path on Hugging Face directly.
    const requestUrl = new URL(request.url);
    if (requestUrl.searchParams.get('download') === '1') {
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
        if (candidate.ok && candidate.body && (candidateType.startsWith('video/') || candidateType.includes('octet-stream'))) { fileResponse = candidate; break; }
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
          'Content-Disposition': 'inline; filename="nyxo-ltx-video.mp4"',
          'Cache-Control': 'private, max-age=300',
          ...(fileResponse.headers.get('content-length') ? { 'Content-Length': fileResponse.headers.get('content-length')! } : {}),
        },
      });
    }

    await requireAuth();
    const startedAt = Date.now();
    const upstream = await fetch(`${SPACE_URL}/gradio_api/call/generate_video/${encodeURIComponent(eventId)}`, {
      headers: hfHeaders(), cache: 'no-store', signal: AbortSignal.timeout(295000),
    });
    if (!upstream.ok || !upstream.body) {
      const detail = (await upstream.text()).slice(0, 1600);
      console.error('[LTX_DIAGNOSTIC]', JSON.stringify({ diagnosticId, stage: 'event_stream_http_error', status: upstream.status, contentType: upstream.headers.get('content-type'), detail }));
      return NextResponse.json({ error: `LTX-Ergebnisstream nicht verfügbar (HTTP ${upstream.status}). ${detail || 'Keine Upstream-Details.'}`, diagnosticId }, { status: 502, headers: { 'X-LTX-Diagnostic-ID': diagnosticId } });
    }
    console.info('[LTX_DIAGNOSTIC]', JSON.stringify({ diagnosticId, stage: 'event_stream_open', status: upstream.status, contentType: upstream.headers.get('content-type') }));

    const reader = upstream.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let eventName = 'message';
    let dataLines: string[] = [];
    const logEvent = () => {
      if (!dataLines.length && !eventName) return;
      const raw = dataLines.join('\n');
      console.info('[LTX_DIAGNOSTIC]', JSON.stringify({ diagnosticId, stage: 'sse_event', event: eventName || 'message', elapsedMs: Date.now() - startedAt, data: raw.slice(0, 1800) || null }));
      eventName = 'message';
      dataLines = [];
    };
    const consume = (text: string) => {
      buffer += text;
      const chunks = buffer.split(/\r?\n\r?\n/);
      buffer = chunks.pop() || '';
      for (const chunk of chunks) {
        eventName = 'message';
        dataLines = [];
        for (const line of chunk.split(/\r?\n/)) {
          if (line.startsWith('event:')) eventName = line.slice(6).trim();
          else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
        }
        logEvent();
      }
    };
    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const { value, done } = await reader.read();
          if (value) {
            consume(decoder.decode(value, { stream: true }));
            controller.enqueue(value);
          }
          if (done) {
            consume(decoder.decode());
            if (buffer.trim()) {
              const finalChunk = buffer;
              buffer = '';
              eventName = 'message';
              dataLines = [];
              for (const line of finalChunk.split(/\r?\n/)) {
                if (line.startsWith('event:')) eventName = line.slice(6).trim();
                else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
              }
              logEvent();
            }
            console.info('[LTX_DIAGNOSTIC]', JSON.stringify({ diagnosticId, stage: 'event_stream_closed', elapsedMs: Date.now() - startedAt }));
            controller.close();
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          console.error('[LTX_DIAGNOSTIC]', JSON.stringify({ diagnosticId, stage: 'event_stream_read_error', elapsedMs: Date.now() - startedAt, message }));
          controller.error(error);
        }
      },
      async cancel(reason) { await reader.cancel(reason); },
    });
    return new Response(stream, {
      status: 200,
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'X-Accel-Buffering': 'no',
        'X-LTX-Diagnostic-ID': diagnosticId,
        'X-LTX-Upstream-Status': String(upstream.status),
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unbekannter Fehler beim Abrufen des LTX-Ergebnisses.';
    console.error('[LTX_DIAGNOSTIC]', JSON.stringify({ diagnosticId, stage: 'event_route_failed', message }));
    return NextResponse.json({ error: message, diagnosticId }, { status: message === 'Nicht angemeldet.' ? 401 : 502, headers: { 'X-LTX-Diagnostic-ID': diagnosticId } });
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
