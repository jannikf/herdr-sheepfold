// The GitHub Actions runs of the spaces' repos, kept fresh through `gh`; a run it saw going
// posts a notification when it passes or fails. No view: main.js draws them.
import { exec, notify, window } from "herdr";
import { rowsOf, worth, finished, jobsOf } from "./runs.js";

const BUSY = 20000, QUIET = 60000;
const FIELDS = "databaseId,headBranch,status,conclusion,workflowName,event,displayTitle,createdAt,startedAt,updatedAt,url";
// An account sheepfold.json names is used per call: `gh auth switch` would change it for everything else on this Mac.
const GH = `[ -z "$1" ] || { GH_TOKEN=$(gh auth token --user "$1") || exit 3; export GH_TOKEN; }; shift; exec gh "$@"`;

async function gh(account, args) {
  const r = await exec("sh", ["-c", GH, "sh", account, ...args], { timeout: 30000 });
  if (r.code !== 0) throw new Error(r.stderr.trim() || `gh ended with ${r.code}`);
  return JSON.parse(r.stdout);
}
const jobs = async (r, id) => jobsOf((await gh(r.account, ["run", "view", String(id), "-R", r.repo, "--json", "jobs"])).jobs);

export class Actions {
  constructor() {
    this.runs = {}; // repo -> its latest runs
    this.asked = {}; // repo -> when
    this.changed = {}; // repo -> when a run last changed state
    this.jobs = {}; // run -> jobsOf()
    try { this.usual = JSON.parse(localStorage.getItem("actions.usual") ?? "{}") ?? {}; } catch { this.usual = {}; } // repo + workflow -> { run, ms }
  }

  /** Rows of one repo, as my-spaces lists it: { repo, account, name, prs }. */
  rows(repo, now) { return this.runs[repo.repo] ? worth(rowsOf(repo, this.runs[repo.repo], now), now) : []; }

  usualFor(row) { return this.usual[`${row.repo} ${row.workflow}`]?.ms; }

  ask(repos, cx) {
    if (this.busy || window() === null) return;
    const now = Date.now(), live = (r) => (this.runs[r.repo] ?? []).some((x) => x.status !== "completed");
    const due = repos.filter((r) => now - (this.asked[r.repo] ?? 0) >= (live(r) ? BUSY : QUIET));
    if (!due.length) return;
    this.busy = true;
    cx.spawn(async (cx) => {
      for (const r of due) {
        this.asked[r.repo] = Date.now();
        try {
          const runs = await gh(r.account, ["run", "list", "-R", r.repo, "--limit", "30", "--json", FIELDS]);
          const was = this.runs[r.repo], states = (list) => JSON.stringify(list.map((x) => [x.databaseId, x.status, x.conclusion]));
          if (was && states(runs) !== states(was)) this.changed[r.repo] = Date.now();
          for (const x of finished(was ?? [], runs)) {
            const ok = x.conclusion === "success", pr = x.event === "pull_request" && r.prs.find((p) => p.headRefName === x.headBranch);
            notify({ title: `${r.name}: ${x.workflowName} ${ok ? "passed" : "failed"}`, body: `${pr ? `PR #${pr.number}` : x.headBranch} \u00b7 ${x.displayTitle}`, level: ok ? "success" : "error" });
          }
          this.runs[r.repo] = runs;
          for (const x of runs) if (x.status === "in_progress") {
            this.jobs[x.databaseId] = await jobs(r, x.databaseId);
            await this.learn(r, x.workflowName, runs);
          }
        } catch {} // offline or no access: the last answer stays
        cx.notify();
      }
      this.busy = false;
    });
  }

  // How long a workflow usually takes: its last success, without the wait for a machine.
  async learn(r, workflow, runs) {
    const last = runs.find((x) => x.workflowName === workflow && x.conclusion === "success"), key = `${r.repo} ${workflow}`;
    if (!last || this.usual[key]?.run === last.databaseId) return;
    const j = await jobs(r, last.databaseId);
    if (!j.from || !j.to) return;
    this.usual[key] = { run: last.databaseId, ms: j.to - j.from };
    localStorage.setItem("actions.usual", JSON.stringify(this.usual));
  }
}
