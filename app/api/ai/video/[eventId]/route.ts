import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/server';

export const runtime = 'nodejs';
export const maxDuration = 300;

const SPACE_URL = 'https://cbensimon-wan2-2-fp8da-aoti-preview2.hf.space';

export async function GET(_request: Request, { params }: { params: { eventId: string } }) {
  const eventId = String(params.eventId || 'unknown');
  const requestedDiagnosticId = new URL(_request.url).searchParams.get('diagnosticId') || eventId;
  const diagnosticId = /^[a-f0-9-]{12,64}$/i.test(requestedDiagnosticId) ? requestedDiagnosticId : eventId;
  try {
    await requireAuth();
    if (!/^[a-zA-Z0-9_-]{6,160}$/.test(eventId)) {
      return NextResponse.json({ error: 'Ungültige Wan-Job-ID.' }, { status: 400 });
    }
    const startedAt = Date.now();
    const upstream = await fetch(`${SPACE_URL}/gradio_api/call/generate_video/${encodeURIComponent(eventId)}`, {
      headers: { Accept: 'text/event-stream' }, cache: 'no-store', signal: AbortSignal.timeout(295000),
    });
    if (!upstream.ok || !upstream.body) {
      const detail = (await upstream.text()).slice(0, 1400);
      console.error('[WAN_DIAGNOSTIC]', JSON.stringify({ diagnosticId, stage: 'event_stream_http_error', status: upstream.status, contentType: upstream.headers.get('content-type'), detail }));
      return NextResponse.json({ error: `Wan-Ergebnisstream nicht verfügbar (HTTP ${upstream.status}). ${detail || 'Keine Upstream-Details.'}`, diagnosticId }, { status: 502, headers: { 'X-Wan-Diagnostic-ID': diagnosticId } });
    }
    console.info('[WAN_DIAGNOSTIC]', JSON.stringify({ diagnosticId, stage: 'event_stream_open', status: upstream.status, contentType: upstream.headers.get('content-type') }));

    const reader = upstream.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let eventName = 'message';
    let dataLines: string[] = [];
    const logEvent = () => {
      if (!dataLines.length && !eventName) return;
      const raw = dataLines.join('\n');
      console.info('[WAN_DIAGNOSTIC]', JSON.stringify({ diagnosticId, stage: 'sse_event', event: eventName || 'message', elapsedMs: Date.now() - startedAt, data: raw.slice(0, 1400) || null }));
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
            console.info('[WAN_DIAGNOSTIC]', JSON.stringify({ diagnosticId, stage: 'event_stream_closed', elapsedMs: Date.now() - startedAt }));
            controller.close();
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          console.error('[WAN_DIAGNOSTIC]', JSON.stringify({ diagnosticId, stage: 'event_stream_read_error', elapsedMs: Date.now() - startedAt, message }));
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
        'X-Wan-Diagnostic-ID': diagnosticId,
        'X-Wan-Upstream-Status': String(upstream.status),
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unbekannter Fehler beim Abrufen des Wan-Ergebnisses.';
    console.error('[WAN_DIAGNOSTIC]', JSON.stringify({ diagnosticId, stage: 'event_route_failed', message }));
    return NextResponse.json({ error: message, diagnosticId }, { status: message === 'Nicht angemeldet.' ? 401 : 502, headers: { 'X-Wan-Diagnostic-ID': diagnosticId } });
  }
}
