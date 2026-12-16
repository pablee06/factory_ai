import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/server';
import { findReelRun, githubHeaders } from '@/lib/github-actions';

export const runtime = 'nodejs';
export const maxDuration = 20;

export async function GET(_req: NextRequest, { params }: { params: { jobId: string } }) {
  try {
    await requireAuth();
    if (!/^[0-9a-f-]{36}$/i.test(params.jobId)) throw new Error('Ungültige Job-ID.');
    const { cfg, run } = await findReelRun(params.jobId, _req.nextUrl.searchParams.get('runId'));
    if (!run) return NextResponse.json({ status: 'queued', message: 'GitHub richtet den Cloud-Job ein …' });

    let artifactAvailable = false;
    if (run.status === 'completed' && run.conclusion === 'success') {
      const response = await fetch(`https://api.github.com/repos/${cfg.owner}/${cfg.repo}/actions/runs/${run.id}/artifacts`, {
        headers: githubHeaders(cfg.token), cache: 'no-store',
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Ergebnisdatei konnte nicht abgefragt werden.');
      artifactAvailable = (data.artifacts || []).some((a: any) => a.name === `reel-${params.jobId}` && !a.expired);
    }
    return NextResponse.json({
      status: run.status,
      conclusion: run.conclusion,
      jobId: params.jobId,
      artifactAvailable,
      message: run.status === 'completed'
        ? run.conclusion === 'success' ? 'Deine Reels sind fertig.' : 'Die Cloud-Verarbeitung ist fehlgeschlagen. Öffne den GitHub-Workflow für die Fehlerdetails.'
        : run.status === 'in_progress' ? 'Video wird in der Cloud analysiert und geschnitten …' : 'Cloud-Job wartet auf einen freien Runner …',
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unbekannter Fehler' }, { status: 400 });
  }
}
