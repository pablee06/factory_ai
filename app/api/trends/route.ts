import { NextRequest, NextResponse } from 'next/server';
import { getKeys, requireAuth } from '@/lib/server';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(req: NextRequest) {
  try {
    await requireAuth();
    const q = (req.nextUrl.searchParams.get('q') || '').trim();
    if (!q) return NextResponse.json({ error: 'Bitte gib einen Suchbegriff ein.' }, { status: 400 });

    const k = await getKeys();
    const results: any[] = [];
    const errors: string[] = [];

    if (k.YOUTUBE_API_KEY) {
      try {
        const u = new URL('https://www.googleapis.com/youtube/v3/search');
        u.searchParams.set('part', 'snippet');
        u.searchParams.set('type', 'video');
        // Relevance is important here: viewCount tends to repeat the same viral clips.
        u.searchParams.set('order', 'relevance');
        u.searchParams.set('publishedAfter', new Date(Date.now() - 30 * 86400000).toISOString());
        u.searchParams.set('maxResults', '20');
        u.searchParams.set('regionCode', 'DE');
        u.searchParams.set('relevanceLanguage', 'de');
        u.searchParams.set('videoEmbeddable', 'true');
        u.searchParams.set('safeSearch', 'moderate');
        u.searchParams.set('q', q);
        u.searchParams.set('key', k.YOUTUBE_API_KEY);
        const r = await fetch(u, { cache: 'no-store' });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error?.message || 'YouTube API-Fehler');
        for (const x of j.items || []) {
          if (!x.id?.videoId || !x.snippet) continue;
          results.push({
            source: 'YouTube', title: x.snippet.title,
            description: x.snippet.description, channel: x.snippet.channelTitle,
            url: `https://youtube.com/watch?v=${x.id.videoId}`,
            publishedAt: x.snippet.publishedAt,
            thumbnail: x.snippet.thumbnails?.medium?.url,
          });
        }
      } catch (e) {
        errors.push(`YouTube: ${e instanceof Error ? e.message : 'Unbekannter Fehler'}`);
      }
    }

    if (k.SERPAPI_KEY) {
      try {
        const u = new URL('https://serpapi.com/search.json');
        u.searchParams.set('engine', 'google_trends');
        u.searchParams.set('q', q);
        u.searchParams.set('geo', 'DE');
        u.searchParams.set('data_type', 'RELATED_QUERIES');
        u.searchParams.set('date', 'now 7-d');
        u.searchParams.set('api_key', k.SERPAPI_KEY);
        const r = await fetch(u, { cache: 'no-store' });
        const j = await r.json();
        if (!r.ok || j.error) throw new Error(j.error || 'SerpAPI-Fehler');
        for (const x of j.related_queries?.rising || []) {
          if (x.query) results.push({ source: 'Google Trends', title: x.query, description: `Aktuelle verwandte Suchanfrage zu „${q}“. Anstieg: ${x.value}`, channel: 'Google Trends · letzte 7 Tage' });
        }
      } catch (e) {
        errors.push(`Google Trends: ${e instanceof Error ? e.message : 'Unbekannter Fehler'}`);
      }
    }

    if (!k.YOUTUBE_API_KEY && !k.SERPAPI_KEY) {
      return NextResponse.json({ error: 'Kein Trend-Anbieter eingerichtet. YouTube Data API oder SerpAPI unter Einstellungen eintragen.' }, { status: 400 });
    }
    if (!results.length) {
      return NextResponse.json({ error: errors.join(' | ') || `Keine Ergebnisse für „${q}“ gefunden. Versuche einen anderen Suchbegriff.` }, { status: 502 });
    }

    // Remove duplicate titles while preserving provider relevance order.
    const unique = [...new Map(results.map(item => [item.title.trim().toLocaleLowerCase(), item])).values()];
    return NextResponse.json({ query: q, generatedAt: new Date().toISOString(), results: unique, warnings: errors }, { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0', 'CDN-Cache-Control': 'no-store', 'Vercel-CDN-Cache-Control': 'no-store' } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Fehler' }, { status: 400 });
  }
}
