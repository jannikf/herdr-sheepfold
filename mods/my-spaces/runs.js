// Which of a repo's workflow runs are worth a row, and how far along they are. Pure: no Herdr here.

const FAILED = new Set(["failure", "timed_out", "startup_failure", "action_required"]);
const DAY = 86400000;
const at = (s) => { const n = Date.parse(s ?? ""); return n > 0 ? n : null; };

/** Rows of one repo: the newest run of each workflow on each branch that runs, waits, failed or passed. */
export function rowsOf(repo, runs, now) {
  const seen = new Set(), rows = [];
  for (const r of [...runs].sort((a, b) => at(b.createdAt) - at(a.createdAt))) {
    if (r.conclusion === "skipped" || r.conclusion === "neutral") continue;
    const key = `${r.workflowName} ${r.headBranch} ${r.event === "pull_request"}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const pr = r.event === "pull_request" ? repo.prs.find((p) => p.headRefName === r.headBranch) : null;
    const state = r.status === "in_progress" ? "run" : r.status !== "completed" ? "wait"
      : FAILED.has(r.conclusion) ? "fail" : r.conclusion === "success" ? "pass" : null;
    if (!state) continue; // cancelled
    const when = at(state === "wait" ? r.createdAt : state === "run" ? r.startedAt : r.updatedAt) ?? now;
    // A closed PR's failure, or one from days ago, is nobody's work any more.
    if (state === "fail" && (now - when > 3 * DAY || r.event === "pull_request" && !pr)) continue;
    rows.push({ id: r.databaseId, repo: repo.repo, account: repo.account, space: repo.name, color: repo.color, state, when,
      workflow: r.workflowName, what: pr ? `PR #${pr.number}` : r.headBranch, title: pr?.title ?? r.displayTitle, url: r.url });
  }
  return rows;
}

const FRESH = 15 * 60000, ORDER = { run: 0, fail: 1, wait: 2, pass: 3 };
/** The rows worth showing under a project: running, failed, waiting, just passed. Waiting ones of a branch are one row. */
export function worth(rows, now) {
  const out = [];
  for (const r of rows.filter((r) => r.state !== "pass" || now - r.when < FRESH).sort((a, b) => ORDER[a.state] - ORDER[b.state] || b.when - a.when)) {
    const same = r.state === "wait" && out.find((o) => o.state === "wait" && o.what === r.what);
    if (same) Object.assign(same, { workflow: `${same.workflow}, ${r.workflow}`, when: Math.min(same.when, r.when), url: `https://github.com/${r.repo}/actions` });
    else out.push({ ...r });
  }
  return out;
}

/** Runs that were going in `was` and have now passed or failed. */
export function finished(was, runs) {
  const going = new Set(was.filter((r) => r.status !== "completed").map((r) => r.databaseId));
  return runs.filter((r) => going.has(r.databaseId) && r.status === "completed" && (r.conclusion === "success" || FAILED.has(r.conclusion)));
}

/** From a run's jobs: when work began and ended, steps done, and the step it is on. */
export function jobsOf(jobs) {
  const starts = jobs.filter((j) => j.status !== "queued").map((j) => at(j.startedAt)).filter(Boolean), ends = jobs.map((j) => at(j.completedAt)).filter(Boolean);
  const steps = jobs.flatMap((j) => j.steps ?? []), done = steps.filter((s) => s.status === "completed").length;
  const job = jobs.find((j) => j.status === "in_progress"), step = job?.steps?.find((s) => s.status === "in_progress");
  return { from: starts.length ? Math.min(...starts) : null, to: ends.length ? Math.max(...ends) : null, done, total: steps.length, step: step?.name ?? null, job: job?.name ?? null };
}

/** 0 to 1: time against how long it usually takes, else steps; never full before it is done. */
export function progress(info, usual, now) {
  if (!info?.from) return 0;
  const p = usual > 0 ? (now - info.from) / usual : info.total ? info.done / info.total : 0;
  return Math.max(0.03, Math.min(0.95, p));
}

export const ago = (ms) => { const m = Math.floor(Math.max(0, ms) / 60000); return m < 1 ? "<1m" : m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`; };
