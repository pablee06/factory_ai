import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { requireAuth } from '@/lib/server';
import { githubConfig, githubHeaders } from '@/lib/github-actions';

export const runtime = 'nodejs';
export const maxDuration = 30;

export async function POST(req: NextRequest) {
  try {
    await requireAuth();
    const body = await req.json();
    const url = String(body.url || '').trim();
    const clipSeconds = Number(body.clipSeconds || 30);
    let parsed: URL;
    try { parsed = new URL(url); } catch { throw new Error('Bitte einen gültigen YouTube-Link einfügen.'); }
    const host = parsed.hostname.toLowerCase();
    if (parsed.protocol !== 'https:' || !(host === 'youtu.be' || host === 'youtube.com' || host.endsWith('.youtube.com'))) {
      throw new Error('Aktuell werden nur HTTPS-YouTube-Links unterstützt.');
    }
    if (![30, 45, 60].includes(clipSeconds)) throw new Error('Clip-Länge muss 30, 45 oder 60 Sekunden betragen.');

    const cfg = githubConfig();
    const jobId = randomUUID();
    const response = await fetch(`https://api.github.com/repos/${cfg.owner}/${cfg.repo}/actions/workflows/${encodeURIComponent(cfg.workflow)}/dispatches`, {
      method: 'POST',
      headers: { ...githubHeaders(cfg.token), 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref: cfg.branch, inputs: { job_id: jobId, video_url: url, clip_seconds: String(clipSeconds) } }),
      cache: 'no-store',
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok && response.status !== 204) {
      throw new Error(result.message || `GitHub konnte den Cloud-Job nicht starten (HTTP ${response.status}). Prüfe Token-Rechte und Workflow-Datei.`);
    }
    return NextResponse.json({ jobId, runId: result.workflow_run_id ? String(result.workflow_run_id) : null, status: 'queued', message: 'Cloud-Worker wurde gestartet.' });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unbekannter Fehler' }, { status: 400 });
  }
}
