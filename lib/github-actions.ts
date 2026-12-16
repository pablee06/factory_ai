const API = 'https://api.github.com';

export function githubConfig() {
  const token = process.env.GITHUB_ACTIONS_TOKEN;
  const owner = process.env.GITHUB_REPOSITORY_OWNER;
  const repo = process.env.GITHUB_REPOSITORY_NAME;
  const workflow = process.env.GITHUB_REEL_WORKFLOW || 'reel-cloud.yml';
  const branch = process.env.GITHUB_REPOSITORY_BRANCH || 'main';
  if (!token || !owner || !repo) {
    throw new Error('Cloud-Worker ist noch nicht eingerichtet. In Vercel fehlen GITHUB_ACTIONS_TOKEN, GITHUB_REPOSITORY_OWNER oder GITHUB_REPOSITORY_NAME.');
  }
  return { token, owner, repo, workflow, branch };
}

export function githubHeaders(token: string) {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'AI-Trend-Factory',
  };
}

export async function findReelRun(jobId: string, runId?: string | null) {
  const cfg = githubConfig();
  if (runId && /^\d+$/.test(runId)) {
    const response = await fetch(`${API}/repos/${cfg.owner}/${cfg.repo}/actions/runs/${runId}`, { headers: githubHeaders(cfg.token), cache: 'no-store' });
    const run = await response.json();
    if (!response.ok) throw new Error(run.message || `GitHub-Abfrage fehlgeschlagen (${response.status}).`);
    const workflowMatches = /^\d+$/.test(cfg.workflow)
      ? Number(run.workflow_id) === Number(cfg.workflow)
      : String(run.path || '').endsWith(`/${cfg.workflow}`) || String(run.path || '') === cfg.workflow;
    if (run.event !== 'workflow_dispatch' || !workflowMatches) throw new Error('Der GitHub-Lauf gehört nicht zum AI Reel Studio. Prüfe GITHUB_REEL_WORKFLOW (Dateiname oder Workflow-ID).');
    return { cfg, run };
  }
  const url = `${API}/repos/${cfg.owner}/${cfg.repo}/actions/workflows/${encodeURIComponent(cfg.workflow)}/runs?event=workflow_dispatch&branch=${encodeURIComponent(cfg.branch)}&per_page=100`;
  const response = await fetch(url, { headers: githubHeaders(cfg.token), cache: 'no-store' });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || `GitHub-Abfrage fehlgeschlagen (${response.status}).`);
  const expected = `AI Reel Studio ${jobId}`;
  const run = (data.workflow_runs || []).find((item: any) => item.display_title === expected || item.name === expected);
  return { cfg, run };
}
