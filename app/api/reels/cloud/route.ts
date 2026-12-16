import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { isIP } from 'node:net';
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
    try { parsed = new URL(url); } catch { throw new Error('Bitte einen gültigen YouTube- oder direkten MP4-Link einfügen.'); }
    const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
    const isYouTube = host === 'youtu.be' || host === 'youtube.com' || host.endsWith('.youtube.com');
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || (parsed.port && parsed.port !== '443')) {
      throw new Error('Videoquellen müssen sichere HTTPS-Links ohne Zugangsdaten und ohne Sonderport sein.');
    }
    if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') || isIP(host)) {
      throw new Error('Lokale oder direkte IP-Adressen sind als Videoquelle nicht erlaubt. Verwende eine öffentliche HTTPS-Adresse.');
    }
    // YouTube links use yt-dlp; other public HTTPS URLs are accepted and checked
    // by the worker for a real MP4 response before processing.
    if (!isYouTube && !host.includes('.')) throw new Error('Bitte verwende eine öffentliche Domain als MP4-Quelle.');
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
