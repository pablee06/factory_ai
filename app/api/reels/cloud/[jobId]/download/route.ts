import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/server';
import { findReelRun, githubHeaders } from '@/lib/github-actions';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function GET(_req: NextRequest, { params }: { params: { jobId: string } }) {
  try {
    await requireAuth();
    if (!/^[0-9a-f-]{36}$/i.test(params.jobId)) throw new Error('Ungültige Job-ID.');
    const { cfg, run } = await findReelRun(params.jobId, _req.nextUrl.searchParams.get('runId'));
    if (!run || run.status !== 'completed' || run.conclusion !== 'success') throw new Error('Die Reels sind noch nicht fertig oder der Job ist fehlgeschlagen.');
    const listResponse = await fetch(`https://api.github.com/repos/${cfg.owner}/${cfg.repo}/actions/runs/${run.id}/artifacts`, {
      headers: githubHeaders(cfg.token), cache: 'no-store',
    });
    const list = await listResponse.json();
    if (!listResponse.ok) throw new Error(list.message || 'Ergebnisdatei konnte nicht gefunden werden.');
    const artifact = (list.artifacts || []).find((a: any) => a.name === `reel-${params.jobId}` && !a.expired);
    if (!artifact) throw new Error('Die Ergebnisdatei ist nicht mehr verfügbar. Starte die Analyse erneut.');

    const download = await fetch(`https://api.github.com/repos/${cfg.owner}/${cfg.repo}/actions/artifacts/${artifact.id}/zip`, {
      headers: githubHeaders(cfg.token), cache: 'no-store',
    });
    if (!download.ok || !download.body) throw new Error(`Download von GitHub fehlgeschlagen (HTTP ${download.status}).`);
    return new NextResponse(download.body, {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="AI-Reel-Studio-${params.jobId.slice(0, 8)}.zip"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unbekannter Fehler' }, { status: 400 });
  }
}
