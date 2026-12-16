import { NextResponse } from 'next/server';
import { Client } from '@gradio/client';

export const runtime = 'nodejs';
export const maxDuration = 60;

const SPACE = 'black-forest-labs/FLUX.1-schnell';
const SPACE_URL = 'https://black-forest-labs-flux-1-schnell.hf.space';

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const prompt = String(body?.prompt || '').trim();
    if (!prompt) return NextResponse.json({ error: 'Es fehlt eine Bildbeschreibung.' }, { status: 400 });
    if (prompt.length > 5000) return NextResponse.json({ error: 'Die Bildbeschreibung ist zu lang.' }, { status: 400 });

    const client = await Client.connect(SPACE);
    const result: any = await client.predict('/infer', [prompt, 0, true, 576, 1024, 4]);
    const first = result?.data?.[0];
    const raw = typeof first === 'string' ? first : (first?.url || first?.path || '');
    if (!raw) throw new Error('FLUX hat kein Bild zurückgegeben.');

    let fileUrl = String(raw);
    if (!/^https?:\/\//i.test(fileUrl)) {
      fileUrl = fileUrl.startsWith('/')
        ? `${SPACE_URL}${fileUrl}`
        : `${SPACE_URL}/gradio_api/file=${fileUrl}`;
    }

    const imageResponse = await fetch(fileUrl, { cache: 'no-store' });
    if (!imageResponse.ok) throw new Error(`Das generierte Bild konnte nicht abgerufen werden (HTTP ${imageResponse.status}).`);
    const contentType = imageResponse.headers.get('content-type') || 'image/png';
    if (!contentType.startsWith('image/')) throw new Error('FLUX hat keine gültige Bilddatei zurückgegeben.');
    const bytes = Buffer.from(await imageResponse.arrayBuffer());
    if (!bytes.length) throw new Error('FLUX hat eine leere Bilddatei zurückgegeben.');

    return NextResponse.json({ imageBase64: bytes.toString('base64'), contentType });
  } catch (error: any) {
    const message = error?.message || 'Die Verbindung zum Hugging-Face-Bildgenerator ist fehlgeschlagen.';
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
