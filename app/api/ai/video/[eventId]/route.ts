import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/server';

export const runtime = 'nodejs';
export const maxDuration = 300;

const SPACE_URL = 'https://cbensimon-wan2-2-fp8da-aoti-preview2.hf.space';

export async function GET(_request: Request, { params }: { params: { eventId: string } }) {
  try {
    await requireAuth();
    const eventId = String(params.eventId || '');
    if (!/^[a-zA-Z0-9_-]{6,160}$/.test(eventId)) {
      return NextResponse.json({ error: 'Ungültige Wan-Job-ID.' }, { status: 400 });
    }
    const upstream = await fetch(`${SPACE_URL}/gradio_api/call/generate_video/${encodeURIComponent(eventId)}`, {
      headers: { Accept: 'text/event-stream' }, cache: 'no-store', signal: AbortSignal.timeout(295000),
    });
    if (!upstream.ok || !upstream.body) {
      const detail = (await upstream.text()).slice(0, 700);
      return NextResponse.json({ error: `Wan-Ergebnisstream nicht verfügbar (HTTP ${upstream.status}). ${detail}` }, { status: 502 });
    }
    return new Response(upstream.body, {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unbekannter Fehler beim Abrufen des Wan-Ergebnisses.';
    return NextResponse.json({ error: message }, { status: message === 'Nicht angemeldet.' ? 401 : 502 });
  }
}
