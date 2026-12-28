// What a repo's open PRs and builds amount to, from gh's JSON. Pure: it never touches Herdr.
// A status is { state: "fail" | "wait" | "pass" | "none", text, tip, url }, or null for nothing to say.

const BAD = new Set(["FAILURE", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED", "STARTUP_FAILURE", "ERROR"]);
const RANK = { fail: 3, wait: 2, pass: 1, none: 0 };

/** "owner/repo" of a GitHub remote's address (https, ssh, with or without a login in it), else null. */
export const repoOf = (url) => /github\.com(?::\d+)?[:/]+([\w.-]+\/[\w.-]+?)(?:\.git)?\/?\s*$/.exec(url)?.[1] ?? null;

function checksOf(rollup) {
  const last = new Map(); // a rerun replaces the run before it
  for (const c of rollup ?? []) {
    const name = c.name ?? c.context ?? "check", key = `${c.workflowName ?? ""}/${name}`;
    const result = c.state ? (/^(PENDING|EXPECTED)$/.test(c.state) ? "wait" : BAD.has(c.state) ? "fail" : "pass")
      : c.status !== "COMPLETED" ? "wait" : BAD.has(c.conclusion) ? "fail" : c.conclusion === "SUCCESS" ? "pass" : "skip";
    const at = c.startedAt ?? "";
    if (!last.has(key) || at >= last.get(key).at) last.set(key, { name, result, at });
  }
  return [...last.values()].filter((c) => c.result !== "skip");
}

export function prStatus(pr) {
  const checks = checksOf(pr.statusCheckRollup);
  const of = (r) => checks.filter((c) => c.result === r).map((c) => c.name);
  const failed = of("fail"), waiting = of("wait"), passed = of("pass"), why = [];
  if (pr.mergeable === "CONFLICTING") why.push("Has conflicts");
  if (pr.reviewDecision === "CHANGES_REQUESTED") why.push("Changes requested");
  if (failed.length) why.push(`Failed: ${failed.slice(0, 4).join(", ")}${failed.length > 4 ? ` and ${failed.length - 4} more` : ""}`);
  const state = why.length ? "fail" : waiting.length ? "wait" : passed.length ? "pass" : "none";
  if (waiting.length) why.push(`${waiting.length} of ${checks.length} checks not finished`);
  else if (passed.length && !failed.length) why.push(`${passed.length === 1 ? "The check" : `All ${passed.length} checks`} passed`);
  else if (!checks.length) why.push("No checks");
  if (pr.isDraft) why.push("Draft");
  if (pr.reviewDecision === "APPROVED") why.push("Approved");
  return { state, text: `#${pr.number}`, tip: `#${pr.number} ${pr.title}\n${why.join(" · ")}`, url: pr.url };
}

/** The latest builds of a branch: only worth a word while they run or when they failed. */
export function buildStatus(runs, branch) {
  const mine = (runs ?? []).filter((r) => r.event !== "pull_request"); // newest first
  const commit = mine[0]?.headSha, last = new Map();
  for (const r of mine) if (r.headSha === commit && !last.has(r.workflowName)) last.set(r.workflowName, r);
  const all = [...last.values()];
  const failed = all.find((r) => BAD.has(String(r.conclusion).toUpperCase())), running = all.find((r) => r.status !== "completed");
  const r = failed ?? running;
  if (!r) return null;
  const words = failed ? (r.conclusion === "cancelled" ? "was cancelled" : "failed") : r.status === "in_progress" ? "is running" : "is waiting to start";
  return { state: failed ? "fail" : "wait", text: "Build", tip: `${r.workflowName} ${words} on ${branch}`, url: r.url };
}

/** What a space shows: its branch's PR, else the repo's open ones, else its branch's build. */
export function statusOf(repo, branch, prs, runs) {
  const own = prs.find((p) => p.headRefName === branch && !p.isCrossRepository);
  if (own) return prStatus(own);
  const all = prs.map(prStatus);
  if (all.length === 1) return all[0];
  if (all.length) {
    const state = all.reduce((m, p) => (RANK[p.state] > RANK[m] ? p.state : m), "none");
    return { state, text: `${all.length} PRs`, tip: all.slice(0, 6).map((p) => p.tip.replace("\n", ": ")).join("\n"), url: `https://github.com/${repo}/pulls` };
  }
  return buildStatus(runs, branch);
}
