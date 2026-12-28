// Workspace spaces: stable colored avatars, worktrees under their checkout,
// grouped by machine when more than one is known. After a space's name, the repo
// its first terminal is in now, only where unusual: branch, ahead/behind. Under it, what goes on in that
// project: a box per busy agent and a line per GitHub Actions run that matters (the chevron folds them
// away). Click to switch, right-click for its menu, drag to reorder.

import { View, div, svg, image } from "gpui-kit";
import * as fs from "fs/promises";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { spaces, machines, panes, run, openOverlay, exec, hc, theme, shared, setShared, watchFolder, window, layout, appHome, settings, readTextFile, checking, agents, terminals, setAgentOrder } from "herdr";

import { configOf, accountFor } from "./config.js";
import { repoOf, statusOf } from "./github.js";
import { Actions } from "./actions.js";
import { progress, ago } from "./runs.js";
import { Schedule } from "./schedule.js";
import { planRows, when } from "./plans.js";

// A repo's open PRs and a branch's builds, a line of JSON each. A gh account sheepfold.json names is used
// per call: `gh auth switch` would change it for everything else on this Mac.
const ASK = `[ -z "$1" ] || { GH_TOKEN=$(gh auth token --user "$1") || exit 3; export GH_TOKEN; }
gh pr list -R "$2" --state open --limit 20 --json number,title,url,headRefName,isCrossRepository,isDraft,mergeable,reviewDecision,statusCheckRollup --jq tojson || exit 4
gh run list -R "$2" --branch "$3" --limit 10 --json headSha,status,conclusion,workflowName,event,url --jq tojson || echo '[]'`;
const ASK_EVERY = 180000, ASK_SOON = 45000; // soon: while a check runs

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// Where a space is now: its first terminal's live folder, else where it was made.
// `ps`: panes(), read once by the caller (each read copies every pane).
function place(s, ps) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}
// Sizes of the big rows; worktree rows stay small.
const ICON = 34;
const rowHeight = ({ tree }) => (tree ? 28 : 50);

// What a space wants from you: "blocked" (an agent waits for your answer), "done" (one
// finished while you weren't looking; Herdr clears it once you open it), else null.
const attention = (w) => (w.status === "blocked" || w.status === "done" ? w.status : null);
// Clear tints for light mode: the theme's own colors at low strength turn muddy on lavender.
const TINT = { blocked: { box: "#fff3df", pill: "#ffe0b0", ink: "#8a4600" }, done: { pill: "#d9f3e5", ink: "#0a6b4c" } }; // running follows the theme
const MAX_RUNS = 3; // lines of builds under a project; the rest is "2 more"
const openLink = (url) => { if (/^https:\/\/(github\.com|claude\.ai)\//.test(url ?? "")) exec("open", [url]); };

// To the rail (on macOS wide enough for the traffic lights), or back to the width it had.
function toggleSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  if (!narrow()) setShared("sidebar.width", width);
  setShared("sidebar.collapsed", !narrow());
  run("layout.resize", { id: "sidebar", px: narrow() ? (shared("sidebar.width") ?? 268) : window()?.platform === "macos" ? 76 : 44 });
}

// What an agent is on: its own title, else a name someone gave the tab, else the program's name.
const cleanTitle = (s) => (s ?? "").replace(/^(?:\[ [!.] \] |[✋⏳]\uFE0F?(?=\s)|(?!(?:\p{Emoji}\uFE0F|[#*]\u20E3))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u, "").trim();
function topic(a, tab) {
  const prog = a.program?.name, live = cleanTitle(a.title);
  const path = /^[~/]|^[A-Za-z]:\\/.test((a.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== a.address && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== a.program?.key;
  if (tab?.named && tab.name !== prog) return tab.name;
  return telling ? live : prog ?? "Agent";
}
const logo = (p, size, color) => (!p?.icon ? svg("mods/workspace-chrome/terminal.svg").size(size).flex_none().text_color(color)
  : p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none());

// A space's icon, the first there is: space-icons/mine/<name>.png or .svg (picked by hand), the one its
// project has (find-icon.sh, kept in space-icons/), space-icons/mine/fallback/<name>.png (until the project
// has one), else a colored letter. <name>: the space's, lower case, dashes for anything but
// letters and digits ("My App" -> my-app.png). Pictures made here stay out of mods/: a file
// written there reloads every copy.
const MADE = "space-icons";
const LOOK_AGAIN = 300000; // a project's icon can change: looked at this often
const hash = (text) => { let h = 5381; for (const c of text) h = (h * 33 + c.codePointAt(0)) >>> 0; return h.toString(36); };
// A picture on another machine, as base64: a small png where it has sips, else as it is.
const SEND = 'case $1 in *.svg | *.ico) base64 < "$1" ;; *) t=$(mktemp) && if sips -s format png -Z 256 "$1" --out "$t" >/dev/null 2>&1; then base64 < "$t"; else base64 < "$1"; fi; rm -f "$t" ;; esac';
const ICONS = `${MADE}/mine`;
const slug = (name) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
const RAIL_CELL = 32;
const railCell = (el) => h_flex().flex_none().justify_center().child(el);
const where = (s, ps) => JSON.stringify([s.machine ?? null, place(s, ps)]);
const base = (path) => path.replace(/\/+$/, "").split("/").pop();
// A repo's name from its git folder: the folder holding .git, a bare repo's own
// name, or the folder holding a hidden bare repo (<project>/.bare).
const repoName = (common) => {
  if (common.endsWith("/.git")) return base(common.slice(0, -5));
  const own = base(common);
  return own === ".bare" ? base(common.slice(0, -own.length - 1)) : own.replace(/\.git$/, "");
};
// Changes made outside Herdr (an editor's save, a commit in another app): looked
// for this often, in repos the list shows, while the window is in front.
const FALLBACK = 60000;
// Places looked at together (two git runs each). All at once, a few hundred spaces
// run out of the app's open files (256 when started from the Dock on macOS) or
// past a machine core's 16 running execs, and those spaces wait for FALLBACK.
const AT_ONCE = 6;

// Both runs, finished: a place isn't done while one of its runs still holds a slot.
async function both(a, b) {
  const done = await Promise.allSettled([a, b]);
  const failed = done.find((d) => d.status === "rejected");
  if (failed) throw failed.reason;
  return done.map((d) => d.value);
}

// What a stored color name looks like on an avatar (the same in every mod
// that draws space avatars): one strong color per hue, light and dark alike.
const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };

// Keep the whole leading emoji in the avatar (same rule in spaces and picker).
// Newer pictographs such as 🖥 may be drawn as emoji without VS16. A trailing
// selector, modifier or joiner can signal that we matched only part of a glyph.
const EMOJI = /^(?:[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|(?:\p{Emoji_Presentation}|(?=[\u{1F000}-\u{1FFFF}])\p{Extended_Pictographic}|\p{Extended_Pictographic}(?=\uFE0F)|\p{Emoji_Modifier_Base}(?=\p{Emoji_Modifier}))\uFE0F?[\p{Emoji_Modifier}\u{E0020}-\u{E007F}]*(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*)(?![\p{Grapheme_Extend}\p{Emoji_Modifier}\u200D])/u;
function spaceAvatar(name) {
  return EMOJI.exec(name)?.[0] ?? ([...name][0]?.toUpperCase() ?? "?");
}

// A space speaks up only when something in it needs you.
export function glyph(status) {
  return status === "blocked" || status === "done" ? "●" : "·";
}

export function tone(t, status) {
  return t[status] ?? t.unknown;
}

export default class Spaces extends View {
  init(_props, cx) {
    this.git = {}; // where() -> { name, branch, ahead, behind, repo, linked }, null: not a repo
    this.checked = {}; // where() -> when it was last looked at
    this.unsure = new Set(); // where()s git couldn't answer for (a machine away)
    this.pending = new Set(); // where()s to look at next
    this.busy = {}; // pane -> an agent working or a program in front of its shell
    this.ready = {}; // machine -> its layout was readable at the last look
    this.at = {}; // space -> its where() at the last look
    this.watching = new Map(); // local repos' pending folder watches
    // Spaces made while this runs wait (at most a moment) for their git, so a
    // worktree appears under its repo instead of jumping there.
    this.shown = new Set(spaces().map((s) => s.id));
    this.born = {};
    this.pressed = null;
    this.over = null;
    this.scroll = ScrollHandle.new(); // the list's position: the active space is brought into view through it
    this.activeAt = -1; // the active space's place among the list's children (headers and rows), -1 when not drawn
    this.machines = [];
    this.icons = {}; // slug -> its picture's path
    this.colors = {}; // slug -> its color, from sheepfold.json
    this.hub = {}; // where() + branch -> { at, ahead, status }: its PRs and builds on GitHub
    this.config = null; // sheepfold.json, once read: nothing is asked before
    this.actions = new Actions();
    this.schedule = new Schedule();
    try { this.homes = JSON.parse(localStorage.getItem("plans.homes") ?? "{}") ?? {}; } catch { this.homes = {}; } // repo -> its space, for before GitHub has answered
    try { this.plansOpen = new Set(JSON.parse(localStorage.getItem("plans.open") ?? "[]")); } catch { this.plansOpen = new Set(); } // spaces whose scheduled tasks are unfolded
    try { this.shut = new Set(JSON.parse(localStorage.getItem("spaces.shut") ?? "[]")); } catch { this.shut = new Set(); } // spaces whose card is folded
    this.fallback = {}; // slug -> its picture's path, for a project without one
    this.looked = {}; // ownKey() -> { place, at }: when its project was last looked at
    try { this.found = JSON.parse(localStorage.getItem("icons.found") ?? "{}"); } catch { this.found = {}; } // ownKey() -> { from, file, color }
    cx.spawn(async (cx) => {
      try {
        for (const f of await fs.readdir(`${appHome()}/${ICONS}`)) {
          const m = /^(.+)\.(png|svg)$/i.exec(f);
          if (m) this.icons[m[1].toLowerCase()] = `${ICONS}/${f}`;
        }
        for (const f of await fs.readdir(`${appHome()}/${ICONS}/fallback`)) {
          const m = /^(.+)\.(png|svg)$/i.exec(f);
          if (m) this.fallback[m[1].toLowerCase()] = `${ICONS}/fallback/${f}`;
        }
      } catch {} // no folder: letters everywhere
      await this.configure(cx);
    });
    try {
      this.reconnecting = JSON.parse(localStorage.getItem("machines.reconnecting") ?? "{}");
      if (!this.reconnecting || typeof this.reconnecting !== "object" || Array.isArray(this.reconnecting)) this.reconnecting = {};
      for (const state of Object.values(this.reconnecting)) state.busy = false;
    } catch { this.reconnecting = {}; }
    try { this.folded = new Set(JSON.parse(localStorage.getItem("machines.folded") ?? "[]")); } catch { this.folded = new Set(); }
    this.refreshMachines(cx);
    cx.timer.every(15000, cx => this.refreshMachines(cx));
    // Refresh only when the refs could have changed (see `due`).
    cx.timer.every(250, (cx) => this.checkNew(cx));
    if (!checking()) {
      this.findIcons(cx);
      cx.timer.every(3000, (cx) => this.findIcons(cx));
      cx.timer.every(3000, (cx) => this.askGitHub(cx));
      cx.timer.every(5000, (cx) => this.actions.ask(this.repos(), cx));
      cx.timer.every(30000, (cx) => cx.notify()); // the minutes on the lines
      cx.timer.every(60000, (cx) => { cx.spawn((cx) => this.configure(cx)); });
      cx.timer.every(5000, (cx) => { if (this.config?.scheduled_tasks) this.schedule.ask(cx); }); // at most once an hour: see schedule.js
    }
  }

  // Reads the person's settings, now and every minute, and asks for the scheduled tasks if they want them.
  async configure(cx) {
    let text = "";
    try { text = (await readTextFile(`${appHome()}/sheepfold.json`)) ?? ""; } catch {} // none: the defaults
    this.config = configOf(text);
    this.colors = this.config.colors;
    if (this.config.scheduled_tasks && !checking()) this.schedule.ask(cx);
    cx.notify();
  }

  // Asks GitHub about the spaces' repos, one at a time: new places and branches, after a push, and now and then.
  // gh runs here, also for a repo on another machine.
  askGitHub(cx) {
    if (this.asking || !this.config) return;
    const now = Date.now(), ps = panes(), due = [];
    for (const w of spaces()) {
      const at = where(w, ps), g = this.git[at];
      if (!g || g.branch === "(detached)") continue;
      const key = `${at} ${g.branch}`, was = this.hub[key];
      const pushed = was && g.ahead < was.ahead && now - was.at > 5000 || this.actions.changed[was?.repo] > was?.at;
      if (was) was.ahead = g.ahead;
      if (due.some((d) => d.key === key)) continue;
      if (!was || pushed || window().active && now - was.at > (was.status?.state === "wait" ? ASK_SOON : ASK_EVERY)) due.push({ key, at, g });
    }
    if (!due.length) return;
    this.asking = true;
    cx.spawn(async (cx) => {
      for (const { key, at, g } of due) {
        const was = this.hub[key];
        const next = (this.hub[key] = { at: Date.now(), ahead: g.ahead, status: was?.status ?? null, repo: was?.repo, account: was?.account, prs: was?.prs ?? [] });
        try {
          const [on, cwd] = JSON.parse(at);
          const r = await exec("git", ["remote", "get-url", "origin"], { cwd, on, timeout: 15000 });
          const repo = r.code === 0 ? repoOf(r.stdout) : null;
          if (!repo) { next.status = null; continue; }
          Object.assign(next, { repo, account: accountFor(this.config, cwd) });
          const got = await exec("sh", ["-c", ASK, "sh", next.account, repo, g.branch], { timeout: 30000 });
          if (got.code !== 0) throw new Error(got.stderr);
          const [prs, runs] = got.stdout.trim().split("\n").map((line) => JSON.parse(line));
          next.status = statusOf(repo, g.branch, prs, runs);
          next.prs = prs.map((p) => ({ number: p.number, title: p.title, headRefName: p.headRefName }));
          cx.notify();
        } catch {} // offline or no access: keep what it showed
      }
      this.asking = false;
    });
  }

  // Each repo once, with the first space it is in: that one shows its builds.
  repos() {
    const ps = panes(), repos = new Map();
    for (const w of spaces()) {
      const at = where(w, ps), g = this.git[at], h = g && this.hub[`${at} ${g.branch}`];
      if (h?.repo && !repos.has(h.repo)) repos.set(h.repo, { repo: h.repo, account: h.account, space: w.id, name: w.name, prs: h.prs });
    }
    return [...repos.values()];
  }

  // What goes on in each space, by its id: { busy, idle: agents, runs }. Read once per draw.
  going() {
    const now = Date.now(), all = new Map(spaces().map((s) => [s.id, { busy: [], idle: [], runs: [], plans: [] }]));
    const URGENT = { blocked: 0, done: 1, working: 2 };
    for (const a of agents()) all.get(a.space)?.[a.status in URGENT ? "busy" : "idle"].push(a);
    for (const g of all.values()) g.busy.sort((a, b) => URGENT[a.status] - URGENT[b.status]);
    for (const r of this.repos()) {
      all.get(r.space).runs = this.actions.rows(r, now);
      const repo = r.repo.toLowerCase();
      if (this.homes[repo] !== r.space) {
        this.homes[repo] = r.space;
        localStorage.setItem("plans.homes", JSON.stringify(this.homes));
      }
    }
    // Claude's scheduled tasks go with their repo's space; the rest is shown under the list.
    const list_ = spaces(), loose = [];
    for (const task of this.config?.scheduled_tasks ? this.schedule.tasks : []) {
      const home = task.repo && list_.find((s) => s.id === this.homes[task.repo.toLowerCase()]);
      if (home) all.get(home.id)?.plans.push(task); else loose.push(task);
    }
    for (const w of list_) { const g = all.get(w.id); if (g) g.plans = planRows(g.plans, w.name, now); }
    this.loose = planRows(loose, null, now);
    return all;
  }

  // What an agent is on, since when, and how it stands. Amber as a whole when it waits for you.
  agentBox(a, w, t) {
    const tint = (st) => TINT[st] ?? { pill: theme().working + "24", ink: theme().working };
    const now = Date.now(), dark = settings().dark, spent = a.since ? ago(now - a.since) : null;
    const words = topic(a, (w.tabs ?? []).find((x) => x.id === a.tab));
    const helpers = terminals().filter((x) => x.parent === a.address && x.status === "working").length;
    const [color, label, icon, when] = {
      working: [t.working, "Running", svg("mods/workspace-chrome/spinner.svg").spin(900), spent && `Started ${spent} ago`],
      blocked: [t.blocked, "Needs input", svg("mods/my-spaces/message.svg"), spent && `Waiting ${spent}`],
      done: [t.done, "Done", svg("mods/workspace-chrome/check.svg"), spent && `Finished ${spent} ago`],
    }[a.status];
    const about = [when, helpers && `${helpers} helper${helpers > 1 ? "s" : ""}`].filter(Boolean).join(" \u00b7 ");
    const quiet = w.active ? t.background + (dark ? "66" : "8c") : dark ? t.background + "80" : t.canvas;
    return h_flex().id(`agent-${a.address}`).mx(7).mb(6).pl(8).pr(8).py(7).gap(8).flex_none().items_center().rounded(8).cursor_pointer()
      .bg(a.status !== "blocked" ? quiet : dark ? color + "2b" : TINT.blocked.box).hover((s) => s.bg(color + (dark ? "3d" : "26")))
      .tooltip(`${a.program?.name ?? "Agent"}: ${words}`)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); run("pane.focus", { pane: a.pane }); })
      .child(logo(a.program, 15, t.foreground))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(div().w_full().max_h(33).overflow_hidden().line_height("16px").text_size(12.5).font_medium().text_color(t.foreground).child(words))
        .when(Boolean(about), (el) => el.child(div().w_full().truncate().text_size(11.5).text_color(t.muted).child(about))))
      .child(h_flex().flex_none().h(24).px(8).gap(5).items_center().rounded(7).bg(dark ? color + "33" : tint(a.status).pill)
        .text_size(12).font_semibold().text_color(dark ? color : tint(a.status).ink).child(icon.size(12).flex_none().text_color(dark ? color : tint(a.status).ink)).child(label));
  }

  runLine(r, w, t) {
    const now = Date.now(), j = r.state === "run" ? this.actions.jobs[r.id] : null, usual = this.actions.usualFor(r);
    const spent = ago(now - (j?.from ?? r.when)), branch = this.git[where(w, panes())]?.branch;
    const [mark, color, word, state] = {
      run: ["spinner", t.working, "running", j?.step ? `Now: ${j.step} (step ${Math.min(j.done + 1, j.total)} of ${j.total})` : "Running"],
      wait: ["clock", t.muted, "waiting", `Waiting ${spent} for GitHub to start it`],
      fail: ["x", t.ansi1, "failed", `Failed ${spent} ago`],
      pass: ["check", t.done, "passed", `Passed ${spent} ago`],
    }[r.state];
    // The branch only where it says something: not the main one, nor the one the space is on.
    const what = /^(main|master)$/.test(r.what) || r.what === branch ? "" : ` \u00b7 ${r.what}`;
    const sign = svg(`mods/workspace-chrome/${mark}.svg`).size(13).flex_none().text_color(color);
    return this.action(`run-${r.id}`, t, {
      sign: r.state === "run" ? sign.spin(900) : sign, words: `${r.workflow} ${word}${what}`,
      right: r.state === "run" && usual ? `${spent} of ~${Math.max(1, Math.round(usual / 60000))}m` : spent,
      tip: `${r.workflow} on ${r.what}\n${r.title}\n${state}`, click: () => openLink(r.url),
      bar: r.state === "run" ? div().h(3).rounded(2).bg(t.selected).child(div().id(`run-${r.id}-bar`).h_full().rounded(2).bg(color)
        .w(`${Math.round(progress(j, usual, now) * 100)}%`).transition("width", { duration: 600, easing: "ease-out" })) : null,
    });
  }

  action(id, t, { sign, words, right, tip, click, bar }) {
    return h_flex().id(id).h(25).pl(8).pr(7).gap(7).flex_none().items_center().rounded(6).cursor_pointer().hover((s) => s.bg(t.accent + "1a")).tooltip(tip)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); click(); })
      .child(h_flex().w(14).flex_none().justify_center().child(sign))
      .child(v_flex().flex_1().min_w(0).gap(2).child(div().w_full().truncate().text_size(12.5).line_height("16px").text_color(t.muted).child(words)).when(Boolean(bar), (el) => el.child(bar)))
      .child(div().flex_none().text_size(12).text_color(t.muted).child(right));
  }

  // A project's builds, under their own heading, along a thin tree line.
  builds(w, runs, line, t) {
    const more = runs.length > MAX_RUNS ? runs.slice(MAX_RUNS - 1) : [], shown = more.length ? runs.slice(0, MAX_RUNS - 1) : runs;
    return v_flex().id(`builds-${w.id}`).flex_none().mx(7).pb(5)
      .when(line, (el) => el.child(div().mx(4).mt(3).mb(3).h(1).bg(t.border)))
      .child(h_flex().h(30).pl(8).gap(8).items_center().child(svg("mods/my-spaces/workflow.svg").size(14).flex_none().text_color(t.muted))
        .child(div().text_size(12.5).font_semibold().text_color(t.foreground).child("GitHub Actions")))
      .child(h_flex().items_start().child(div().w(1).h_full().ml(15).mr(3).flex_none().bg(t.border))
        .child(v_flex().flex_1().min_w(0).children(shown.map((r) => this.runLine(r, w, t)))
          .when(more.length > 0, (el) => el.child(this.action(`runs-more-${w.id}`, t, { sign: div(), words: `${more.length} more`, right: "",
            tip: more.map((r) => `${r.workflow} \u00b7 ${r.what}`).join("\n"), click: () => openLink(`https://github.com/${more[0].repo}/actions`) })))));
  }

  // Scheduled tasks: one line with the next to run, a click unfolds them all. Failed ones show even folded.
  plans(id, rows, line, t) {
    const now = Date.now(), open = this.plansOpen.has(id), single = id === "loose" && rows.length === 1, next = rows.find((r) => r.at);
    const shown = single ? [] : open ? rows : rows.filter((r) => r.status === "fail" || r.started);
    const page = (r) => openLink(`https://claude.ai/code/routines/${r.id}`);
    const checked = this.schedule.at ? `Checked ${ago(now - this.schedule.at)} ago` : "";
    const last = (r) => (r.suspended ? "Suspended by Claude" : r.status === "fail" ? `Failed ${ago(now - (r.ended ?? r.fired ?? now))} ago` : r.status === "run" ? "Was running when last checked"
      : r.status === "pass" ? `Last run succeeded ${ago(now - (r.ended ?? now))} ago` : "No run yet");
    const mark = (r, size) => {
      const [name, color] = r.started ? ["clock", t.working] : r.status === "fail" ? ["x", t.ansi1] : r.status === "pass" && !single ? ["check", t.done] : ["clock", t.muted];
      return svg(`mods/workspace-chrome/${name}.svg`).size(size).flex_none().text_color(color);
    };
    const bad = single && rows[0].status === "fail" && !rows[0].started;
    const right = single ? (rows[0].started ? `Started ${ago(now - rows[0].started)} ago` : bad ? "Failed" : when(rows[0].at, now)) : open || !next ? "" : `${next.label} ${when(next.at, now)}`;
    return v_flex().id(`plans-${id}`).flex_none().when(id !== "loose", (el) => el.mx(7).pb(5))
      .when(line, (el) => el.child(div().mx(4).mt(3).mb(3).h(1).bg(t.border)))
      .child(h_flex().id(`plans-head-${id}`).h(30).pl(8).pr(7).gap(8).items_center().rounded(6).cursor_pointer().hover((s) => s.bg(t.accent + "1a"))
        .tooltip([single ? `${rows[0].name}\n${last(rows[0])}` : "Scheduled tasks in Claude", checked].filter(Boolean).join("\n"))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => {
          cx.stop_propagation();
          if (single) { page(rows[0]); return; }
          open ? this.plansOpen.delete(id) : this.plansOpen.add(id);
          localStorage.setItem("plans.open", JSON.stringify([...this.plansOpen]));
          cx.notify();
        })
        .child(single ? mark(rows[0], 14) : svg("mods/workspace-chrome/clock.svg").size(14).flex_none().text_color(t.muted))
        .child(div().when(single, (el) => el.flex_1().min_w(0).truncate()).when(!single, (el) => el.flex_none()).text_size(12.5).font_semibold().text_color(t.foreground).child(single ? rows[0].label : `${rows.length} scheduled`))
        .child(div().when(!single, (el) => el.flex_1().min_w(0).truncate().text_right()).when(single, (el) => el.flex_none()).text_size(12).text_color(bad ? t.ansi1 : t.muted).child(right))
        .when(!single, (el) => el.child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(12).flex_none().text_color(t.muted))))
      .when(shown.length > 0, (el) => el.child(h_flex().items_start().child(div().w(1).h_full().ml(15).mr(3).flex_none().bg(t.border))
        .child(v_flex().flex_1().min_w(0).children(shown.map((r) => this.action(`plan-${r.id}`, t, {
          sign: mark(r, 13), words: r.started ? `${r.label} started` : r.suspended ? `${r.label} suspended` : r.status === "fail" ? `${r.label} failed` : r.label,
          right: r.started ? `${ago(now - r.started)} ago` : r.status === "fail" && !open ? `${ago(now - (r.ended ?? r.fired ?? now))} ago` : when(r.at, now),
          tip: [r.name, last(r), checked].filter(Boolean).join("\n"), click: () => page(r),
        }))))));
  }

  // Folded, a card still says what matters most: its agent's state and a build that runs or failed.
  marks(g, t) {
    const a = g.busy[0], r = g.runs.find((r) => r.state === "run" || r.state === "fail");
    const icon = (name, color) => svg(`mods/workspace-chrome/${name}.svg`).size(12).flex_none().text_color(color);
    return [
      ...(r ? [r.state === "run" ? icon("spinner", t.working).spin(900) : icon("x", t.ansi1)] : g.plans?.some((p) => p.status === "fail") ? [icon("x", t.ansi1)] : []),
      ...(a ? [a.status === "working" ? icon("spinner", t.working).spin(900) : div().size(8).flex_none().rounded(4).bg(t[a.status])] : []),
    ];
  }

  // The PR or build of a space, as a small label; a click opens it on GitHub.
  hubLabel(w, t) {
    const at = where(w, panes()), g = this.git[at], s = g && this.hub[`${at} ${g.branch}`]?.status;
    if (!s || s.text === "Build") return null; // builds have their own lines
    const color = { fail: t.ansi1, wait: t.blocked, pass: t.done, none: t.muted }[s.state];
    const mark = { fail: "x", wait: "spinner", pass: "check" }[s.state];
    return h_flex().id(`hub-${w.id}`).flex_none().h(18).px(6).gap(3).rounded(5).items_center().cursor_pointer()
      .bg(color + "1f").hover((el) => el.bg(color + "3d")).text_size(10.5).font_semibold().text_color(color)
      .tooltip(`${s.tip}\nClick to open on GitHub`)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); if (s.url?.startsWith("https://github.com/")) exec("open", [s.url]); })
      .when(Boolean(mark), (el) => el.child(svg(`mods/workspace-chrome/${mark}.svg`).size(10).flex_none().text_color(color)))
      .child(s.text);
  }

  ownKey(w) { return JSON.stringify([w.machine ?? null, slug(w.name)]); }

  // Looks for the projects' icons, one at a time: of new, renamed and moved spaces, and of all now and then.
  findIcons(cx) {
    if (this.finding) return;
    const now = Date.now(), ps = panes(), due = new Map();
    for (const w of spaces()) {
      const key = this.ownKey(w), at = place(w, ps), was = this.looked[key];
      if (this.icons[slug(w.name)] || !at || due.has(key)) continue;
      if (w.machine && machines().find((m) => m.name === w.machine)?.layout !== "ready") continue;
      if (!was || was.place !== at && now - was.at > 10000 || now - was.at > LOOK_AGAIN && window().active) due.set(key, { w, at });
    }
    if (!due.size) return;
    this.finding = true;
    cx.spawn(async (cx) => {
      for (const [key, { w, at }] of due) {
        this.looked[key] = { place: at, at: Date.now() };
        try {
          const own = await this.findIcon(key, w, at);
          if (own === undefined) continue; // as it was
          if (own) this.found[key] = own; else delete this.found[key];
          localStorage.setItem("icons.found", JSON.stringify(this.found));
          cx.notify();
        } catch {} // away or unreadable: keep what it showed, look again later
      }
      this.finding = false;
      cx.notify();
    });
  }

  // { from, file, color }, null for a project without an icon, undefined when nothing changed.
  async findIcon(key, w, at) {
    const home = appHome(), on = w.machine ?? null;
    const r = await exec("sh", ["-c", await readTextFile(`${home}/mods/my-spaces/find-icon.sh`), "sh", w.name, at], { on, timeout: 20000 });
    if (r.code !== 0) throw new Error(r.stderr);
    const line = r.stdout.replace(/\n$/, "");
    if (!line) return null;
    const from = hash(JSON.stringify([on, line])), old = this.found[key];
    if (old?.from === from) return undefined;
    const path = line.split("\t").slice(2).join("\t");
    const file = `${MADE}/${slug(w.name)}-${from}.png`;
    await exec("mkdir", ["-p", `${home}/${MADE}`]); // not there on a new install
    let source = path;
    if (on) {
      const sent = await exec("sh", ["-c", SEND, "sh", path], { on, timeout: 20000 });
      if (sent.code !== 0 || !sent.stdout.trim()) throw new Error(sent.stderr);
      source = `${home}/${MADE}/.in-${from}${/\.(svg|ico)$/i.exec(path)?.[0] ?? ".png"}`;
      const kept = await exec("sh", ["-c", 'printf %s "$1" | base64 -d > "$2"', "sh", sent.stdout.replace(/\s/g, ""), source]);
      if (kept.code !== 0) throw new Error(kept.stderr);
    }
    const made = await exec("osascript", ["-l", "JavaScript", `${home}/mods/my-spaces/make-icon.js`, source, `${home}/${file}`], { timeout: 20000 });
    if (on) await exec("rm", ["-f", source]);
    if (made.code !== 0) throw new Error(made.stderr);
    const color = made.stdout.trim();
    return { from, file, color: /^#[0-9a-f]{6}$/.test(color) ? color : null };
  }

  picture(w) {
    const s = slug(w.name);
    return this.icons[s] ?? this.found[this.ownKey(w)]?.file ?? this.fallback[s] ?? null;
  }

  checkNew(cx) {
    const now = Date.now();
    const sp = spaces();
    for (const s of sp) if (!this.shown.has(s.id)) this.born[s.id] ??= now;
    const due = this.due(now, sp, panes());
    if (due.size) this.refreshGit(due, cx);
    if (sp.some((s) => !this.shown.has(s.id)) || this.orderingDue(now)) cx.notify();
  }

  // Places whose git could have changed: new ones (a new space, a cd), where a
  // command or an agent's turn just ended (a checkout, a commit, edits), those on
  // a machine that is back, and repos in view whose fallback is due.
  due(now, sp, ps) {
    // Moved there: what it knew of that place may be old.
    const at = {};
    for (const s of sp) at[s.id] = where(s, ps);
    const keys = new Set(Object.values(at).filter((k) => JSON.parse(k)[1]));
    for (const k of Object.keys(this.git)) if (!keys.has(k)) {
      delete this.git[k];
      delete this.checked[k];
      this.unsure.delete(k);
    }
    const repos = new Set(Object.values(this.git).filter(Boolean).map((g) => g.repo));
    for (const [repo, pending] of this.watching) if (!repos.has(JSON.stringify([null, repo]))) {
      this.watching.delete(repo);
      pending.cancel();
    }
    const due = new Set([...keys].filter((k) => !(k in this.git)));
    for (const [id, k] of Object.entries(at)) if (this.at[id] && this.at[id] !== k && keys.has(k)) due.add(k);
    this.at = at;
    const spaceOf = {};
    for (const s of sp) for (const t of s.tabs ?? []) spaceOf[t.id] = s;
    const busy = {};
    for (const p of ps) {
      if (!p.terminal || !spaceOf[p.tab]) continue;
      busy[p.pane] = p.status === "working" || !(p.program?.shell || p.program?.agent);
      if (this.busy[p.pane] && !busy[p.pane]) this.sameRepo(at[spaceOf[p.tab].id], keys).forEach((k) => due.add(k));
    }
    this.busy = busy;
    for (const m of machines()) {
      const ready = m.layout === "ready";
      if (ready && this.ready[m.name] === false) for (const k of keys) if (JSON.parse(k)[0] === m.name) due.add(k);
      this.ready[m.name] = ready;
    }
    if (window().active) {
      for (const k of keys) {
        const asks = this.git[k] || this.unsure.has(k);
        if (asks && !this.folded.has(JSON.parse(k)[0]) && now - (this.checked[k] ?? 0) > FALLBACK) due.add(k);
      }
    }
    return due;
  }

  // `key` and the other places in its repo (a commit there moves their ahead/behind).
  sameRepo(key, keys) {
    const repo = this.git[key]?.repo;
    return [key, ...(repo ? [...keys].filter((k) => this.git[k]?.repo === repo) : [])];
  }

  refreshMachines(cx) {
    cx.spawn(async cx => {
      try { const r = await hc(["machine", "ls", "--json"]); if (r.code === 0) this.machines = (JSON.parse(r.stdout).machines ?? []).filter((m) => !m.temporary); } catch {}
      cx.notify();
    });
  }

  rebuilt(machine) {
    return machine?.state === "unreachable" && /^a different core answers there \("[^"]+"\)$/.test(machine.why ?? "");
  }

  reconnect(machine, cx) {
    const name = machine.name;
    if (this.reconnecting[name]?.busy) return;
    const state = this.reconnecting[name] ??= { machine, removed: false };
    state.busy = true;
    state.error = null;
    localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
    cx.notify();
    cx.spawn(async cx => {
      try {
        const ask = async args => {
          const r = await hc([...args, "--json"]);
          if (r.code !== 0) {
            let error;
            try { error = JSON.parse(r.stdout || r.stderr).error?.message; } catch {}
            throw new Error(error || r.stderr || r.stdout || "Couldn't connect.");
          }
        };
        if (!state.removed) {
          await ask(["machine", "rm", name]);
          state.removed = true;
          localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
        }
        const args = ["machine", "add"];
        if (machine.via) args.push("--via", machine.target);
        else args.push(machine.target);
        args.push("--name", name);
        if (machine.session) args.push("--session", machine.session);
        if (machine.temporary) args.push("--temp");
        await ask(args);
        this.folded.delete(name);
        localStorage.setItem("machines.folded", JSON.stringify([...this.folded]));
        delete this.reconnecting[name];
      } catch (e) {
        state.error = String(e.message ?? e);
        state.busy = false;
      }
      localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
      this.refreshMachines(cx);
      cx.notify();
    });
  }

  // One look at a time, each place once however often it was asked for meanwhile.
  refreshGit(keys, cx) {
    for (const k of keys) this.pending.add(k);
    if (this.refreshing) return;
    this.refreshing = true;
    cx.spawn(async (cx) => {
      while (this.pending.size) {
        const keys = [...this.pending];
        this.pending.clear();
        let next = 0;
        await Promise.all(Array.from({ length: Math.min(AT_ONCE, keys.length) }, async () => {
          while (next < keys.length) await this.check(keys[next++], cx);
        }));
      }
      this.refreshing = false;
      cx.notify();
    });
  }

  // One place's git: branch, ahead/behind, its repo.
  async check(key, cx) {
    const [on, cwd] = JSON.parse(key);
    this.checked[key] = Date.now();
    this.unsure.delete(key);
    try {
      // Ref-only reads avoid scanning the worktree or waking its index watch.
      // Two reads: a folder name may itself contain a newline.
      const [r, common] = await both(
        exec("git", ["rev-parse", "--path-format=absolute", "--show-toplevel"], { cwd, on }),
        exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, on }),
      );
      if (r.code !== 0 || common.code !== 0) {
        // Only git's own "no" is remembered as no repo; anything else is asked again.
        if (!/not a git repository/i.test(r.code !== 0 ? r.stderr : common.stderr)) {
          this.unsure.add(key);
          this.git[key] ??= null;
        } else this.git[key] = null;
        return;
      }
      // The repo's own .git folder names it; a worktree's top differs from it.
      const top = r.stdout.replace(/\n$/, ""), repo = common.stdout.replace(/\n$/, "");
      const [branch, counts] = await both(
        exec("git", ["symbolic-ref", "-q", "HEAD"], { cwd, on }),
        exec("git", ["rev-list", "--left-right", "--count", "HEAD...@{upstream}"], { cwd, on }),
      );
      const name = repoName(repo);
      const [ahead, behind] = counts.code === 0 ? counts.stdout.trim().split(/\s+/).map(Number) : [0, 0];
      const info = { name, branch: branch.code === 0 ? branch.stdout.trim().replace(/^refs\/heads\//, "") : "(detached)", ahead, behind, repo: JSON.stringify([on, repo]), linked: repo !== `${top}/.git` };
      this.git[key] = info;
      if (!on) this.watch(repo, cx);
    } catch {
      // Couldn't ask (the machine is away): keep what it showed, look again later.
      this.git[key] ??= null;
      this.unsure.add(key);
    }
  }

  watch(repo, cx) {
    if (this.watching.has(repo)) return;
    const pending = watchFolder(repo);
    this.watching.set(repo, pending);
    cx.spawn(async (cx) => {
      let current = pending;
      try {
        for (;;) {
          await current;
          if (this.watching.get(repo) !== current) return;
          const mine = JSON.stringify([null, repo]);
          const keys = Object.keys(this.git).filter((k) => this.git[k]?.repo === mine);
          if (!keys.length) break;
          this.refreshGit(keys, cx);
          current = watchFolder(repo);
          this.watching.set(repo, current);
        }
      } catch {}
      if (this.watching.get(repo) === current) this.watching.delete(repo);
    });
  }

  menu(w) {
    // A popup is as tall as its items; height is only the most.
    openOverlay({ mod: "menu", kind: "popup", width: 200, height: 260, props: { tab: "space", target: { id: w.id } } });
  }

  orderingDue(now) {
    return this.ordering && now - this.ordering.at >= 1000
      && this.ordering.machines.every(name => machines().some(m => m.name === name && m.layout === "ready"));
  }

  // Spaces in order, each worktree space moved under its main checkout's.
  ordered() {
    const sp = spaces(), ps = panes();
    const ready = (w) => this.shown.has(w.id) || where(w, ps) in this.git || Date.now() - (this.born[w.id] ??= Date.now()) > 1500;
    for (const w of sp) if (!this.shown.has(w.id) && ready(w)) this.shown.add(w.id);
    const list = sp.map((w, i) => ({ w, i, g: this.git[where(w, ps)] ?? null }));
    const mains = new Set(list.filter((r) => r.g && !r.g.linked).map((r) => r.g.repo));
    const nested = (r) => r.g?.linked && mains.has(r.g.repo);
    const out = [];
    const placed = new Set(); // repos whose worktrees are listed (under the first of its spaces)
    for (const r of list) {
      if (nested(r)) continue;
      out.push({ ...r, tree: null });
      if (!r.g || r.g.linked || placed.has(r.g.repo)) continue;
      placed.add(r.g.repo);
      const kids = list.filter((k) => nested(k) && k.g.repo === r.g.repo);
      kids.forEach((k, n) => out.push({ ...k, tree: n === kids.length - 1 ? "└─" : "├─" }));
    }
    // Simulate the batch so later indexes include earlier moves. An attempted
    // write can lose a sync conflict: allow the echo to settle before retrying.
    const order = sp.map(w => w.id);
    const target = out.map(r => r.w.id);
    const key = JSON.stringify([order, target, machines()]);
    if (order.every((id, i) => id === target[i])) {
      this.ordering = null;
    } else if (this.ordering?.key !== key || this.orderingDue(Date.now())) {
      const moved = new Set();
      this.ordering = { key, at: Date.now(), machines: [] };
      for (let i = 0; i < out.length; i++) {
        const from = order.indexOf(out[i].w.id);
        if (from === i) continue;
        run("space.move", { id: out[i].w.id, index: i + 1 });
        moved.add(out[i].w.machine ?? null);
        order.splice(i, 0, order.splice(from, 1)[0]);
      }
      this.ordering.machines = [...moved];
    }
    return out.filter(r => this.shown.has(r.w.id));
  }

  // The rows, under a header per machine once one isn't this computer.
  grouped(t, collapsed) {
    const rows = this.ordered();
    const draw = (r) => (collapsed ? this.compact(r, t) : this.row(r, t));
    // Where the active space's row lands among the children this returns: the list scrolls by its direct
    // children, and machine headers, login notes and loading rows count too.
    this.activeAt = -1;
    let before = 0;
    const remote = [...new Set([...rows.map(r => r.w.machine).filter(Boolean), ...this.machines.map(m => m.name), ...Object.keys(this.reconnecting)])].sort();
    const loading = m => {
      const layout = machines().find(k => k.name === m)?.layout;
      return layout === "loading" || (!layout && this.machines.some(k => k.name === m && k.state === "connected"))
        || spaces().some(s => (s.machine ?? null) === m && !this.shown.has(s.id));
    };
    const loadingRow = m => h_flex().id(`machine-loading-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).items_center().when(collapsed, el => el.justify_center()).text_size(12).text_color(t.dim).child(collapsed ? "…" : "Loading…");
    if (!remote.length) {
      if (loading(null) && !rows.length) return [loadingRow(null)];
      this.activeAt = rows.findIndex(r => r.w.active);
      return rows.map(draw);
    }
    const machineNames = [null, ...remote];
    return machineNames.flatMap((m) => {
      const mine = rows.filter((r) => (r.w.machine ?? null) === m);
      const repair = this.reconnecting[m];
      const machine = this.machines.find(k => k.name === m) ?? repair?.machine;
      const connected = !m || machine?.state === "connected";
      const rebuilt = this.rebuilt(machine) || !!repair;
      const login = machine?.state === "needs_login" ? `hc machine login ${m}` : null;
      const folded = this.folded.has(m);
      // Folded, the machine speaks for its spaces: how many need you, else how many are done.
      const calls = folded ? mine.map((r) => attention(r.w)).filter(Boolean) : [];
      const call = calls.includes("blocked") ? "blocked" : calls[0];
      const icon = svg(`mods/workspace-chrome/${m ? "server" : "monitor"}.svg`).size(13).flex_none();
      const badge = div().absolute().right(-3).bottom(-2).size(6).rounded(3).border_1().border_color(t.chrome).bg(connected ? t.ansi2 : t.dim);
      const head = h_flex().id(`machine-${m ?? "local"}`).h(collapsed ? 26 : 34).flex_none().px(collapsed ? 0 : 10).gap(9).items_center().text_size(collapsed ? 11 : 13).text_color(collapsed ? t.dim : t.muted)
        .when(!collapsed && Boolean(m), el => el.mt(8).relative().child(div().absolute().top(-4).left(6).right(6).h(1).bg(t.border)))
        .when(collapsed && Boolean(call), el => el.bg(t[call] + "30"))
        .when(collapsed, el => el.mt(4).w(RAIL_CELL).justify_center().rounded(6).tooltip(login ? `${m} needs a login: run ${login}. Click for Copy.` : m ? `${m} · ${connected ? "connected" : (machine?.state ?? "asleep").replace(/_/g, " ")}` : "This computer"))
        .cursor_pointer().hover(s => s.bg(t.hover))
        .on_click((_e, cx) => {
          if (collapsed && login) { run("app.settings", { section: "machines" }); return; }
          folded ? this.folded.delete(m) : this.folded.add(m);
          localStorage.setItem("machines.folded", JSON.stringify([...this.folded]));
          cx.notify();
        })
        .when(machine?.keeps_running_after_logout === false, el => el.child(div().id(`machine-logout-${m}`)
          .flex_none().text_color(t.blocked).tooltip("Agents stop when you disconnect. Click for the fix.")
          .on_click((_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "machine-add", kind: "dialog", width: 560 }); }).child("⚠")))
        .when(!collapsed, el => el.child(icon))
        .when(collapsed, el => el.child(div().relative().flex_none().child(icon).when(Boolean(m), el => el.child(badge))))
        .when(!collapsed, el => el.child(div().flex_1().truncate().child(m ?? "This computer"))
          .when(!connected && !rebuilt && !login, el => el.child(div().flex_none().child((machine?.state ?? "asleep").replace(/_/g, " "))))
          .when(rebuilt, el => el.child(h_flex().flex_none().gap(3).items_center()
            .child(div().max_w(140).truncate().child(repair?.error || "rebuilt ·"))
            .child(div().id(`machine-connect-${m}`).text_color(repair?.error ? t.blocked : t.muted)
              .hover(s => s.text_color(t.foreground))
              .tooltip(repair?.error || "This machine was rebuilt or replaced. Click to connect to the new one.")
              .on_click((_e, cx) => { cx.stop_propagation(); this.reconnect(machine, cx); })
              .child(repair?.busy ? "Connecting…" : "Connect"))))
          .child(div().size(6).rounded(3).flex_none().bg(connected ? t.ansi2 : t.dim))
          .when(connected, el => el.child(div().id(`machine-add-${m ?? "local"}`).flex_none().p(4).rounded(5).hover(s => s.bg(t.hover).text_color(t.foreground))
            .on_click((_e, cx) => { cx.stop_propagation(); run("space.new", { machine: m ?? "" }); }).child(svg("mods/workspace-chrome/plus.svg").size(14))))
          .when(Boolean(call), el => el.child(div().flex_none().px(6).h(17).rounded(5).bg(t[call] + "30").text_size(10.5).font_semibold()
            .text_color(t[call]).flex().items_center().child(`${calls.filter((c) => c === call).length} ${call === "blocked" ? "need you" : "done"}`)))
          .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(13).flex_none()));
      const empty = h_flex().id(`machine-new-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().rounded(7)
        .text_size(12).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
        .on_click(() => run("space.new", { machine: m ?? "" }))
        .when(collapsed, el => el.w(RAIL_CELL).rounded(6).justify_center().tooltip(`New space on ${m ?? "this computer"}`)
          .child(h_flex().size(18).rounded(5).border_1().border_color(t.dim).items_center().justify_center()
            .child(svg("mods/workspace-chrome/plus.svg").size(10))))
        .when(!collapsed, el => el.child(svg("mods/workspace-chrome/plus.svg").size(12)).child("New space there"));
      if (!collapsed && rebuilt) { before += 1; return [head]; }
      const cell = collapsed ? railCell : (el) => el;
      const guidance = !collapsed && login ? [v_flex().px(8).pb(6).gap(3).flex_none()
        .child(div().text_size(11).text_color(t.blocked).child("needs a login: run"))
        .child(h_flex().gap(5).items_center()
          .child(div().flex_1().min_w(0).truncate().tooltip(login).text_size(11).text_color(t.muted).child(login))
          .child(div().id(`machine-login-copy-${m}`).flex_none().px(5).py(2).rounded(4)
            .text_size(11).text_color(t.foreground).bg(t.raised).cursor_pointer().hover(s => s.bg(t.hover))
            .on_click((_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(login); this.copiedLogin = login; cx.notify(); })
            .child(this.copiedLogin === login ? "Copied" : "Copy")))] : [];
      const items = [cell(head), ...guidance, ...(folded ? [] : mine.length ? mine.map(draw) : [loading(m) ? loadingRow(m) : cell(empty)])];
      const first = folded ? -1 : mine.findIndex(r => r.w.active);
      if (first >= 0) this.activeAt = before + 1 + guidance.length + first;
      before += items.length;
      return items;
    });
  }

  // Under the name: "herdr \u00b7 spike \u21912 \u21931". The repo goes when the name already
  // says it, and a worktree's branch when it is named after it.
  gitTail(g, tree, name, t) {
    const raw = g.branch ?? "detached";
    const fullName = name.toLowerCase();
    const emoji = EMOJI.exec(name)?.[0];
    const label = emoji ? name.slice(emoji.length).trim().toLowerCase() : fullName;
    const same = (a) => {
      const text = a.toLowerCase();
      return text === fullName || text === label;
    };
    const branch = tree && same(raw) ? "" : raw;
    const repo = tree || same(g.name) ? "" : g.name;
    const where = [repo, branch].filter(Boolean).join(" \u00b7 ");
    if (!where && !g.ahead && !g.behind) return null;
    return h_flex()
      .min_w(0)
      .gap(4)
      .items_center()
      .text_size(12)
      .text_color(t.muted)
      .child(svg("mods/workspace-chrome/git-branch.svg").size(11).flex_none().text_color(t.dim))
      .when(Boolean(where), (el) => el.child(div().min_w(0).truncate().child(where)))
      .when(g.ahead > 0, (el) => el.child(div().flex_none().text_color(t.ansi2).child(`\u2191${g.ahead}`)))
      .when(g.behind > 0, (el) => el.child(div().flex_none().text_color(t.ansi1).child(`\u2193${g.behind}`)));
  }

  // The space's own color: colors.json's by name, else its icon's, else the one Herdr gave it.
  color(w, t) {
    const own = this.colors[slug(w.name)] ?? (this.icons[slug(w.name)] ? null : this.found[this.ownKey(w)]?.color);
    if (own) return own;
    const color = (shared("space.colors") ?? {})[w.id] ?? "ansi6";
    return color.startsWith("#") ? color : (MARK[color] ?? t[color]);
  }

  // The space's icon, else its colored letter.
  mark(w, size, t) {
    const file = this.picture(w);
    if (file) return image(file).size(size).rounded(size / 4).flex_none();
    const fill = this.color(w, t);
    return h_flex().size(size).flex_none().rounded(size / 4).bg(fill).items_center().justify_center()
      .text_size(size * 0.5).font_bold().text_color("#ffffff").child(spaceAvatar(w.name));
  }

  row({ w, i, g, tree }, t) {
    const on = w.active;
    const fromIndex = this.pressed === null ? -1 : spaces().findIndex(s => s.id === this.pressed);
    const hub = this.hubLabel(w, t), g_ = this.now?.get(w.id) ?? { busy: [], runs: [], plans: [] };
    const card = g_.busy.length > 0 || g_.runs.length > 0 || g_.plans.length > 0, shut = this.shut.has(w.id);
    const tail = g ? this.gitTail(g, tree, w.name, t) : null, dark = settings().dark;
    return v_flex()
      .relative()
      .id(`space-${w.id}`)
      .flex_none()
      .rounded(12)
      // The one you're in is lavender, one where something goes on is a card, a quiet one is bare.
      .when(on, (el) => el.bg(t.selected))
      .when(!on && card, (el) => el.bg(dark ? t.raised : t.background).shadow_xs())
      .when(!on && !card, (el) => el.hover((s) => s.bg(t.hover)))
      .when(this.pressed === w.id && this.over !== w.id, (el) => el.opacity(0.5))
      .when(this.pressed !== null && this.over === w.id && this.pressed !== w.id, (el) => el.child(
        div().absolute().left(0).right(0).h(2).bg(t.accent)
          .when(fromIndex < i, line => line.bottom(0))
          .when(fromIndex > i, line => line.top(0)),
      ))
      .on_mouse_down("left", () => {
        this.pressed = w.id;
        this.over = w.id;
      })
      .on_mouse_move((_e, cx) => {
        const source = spaces().find(s => s.id === this.pressed);
        const over = source && (source.machine ?? null) === (w.machine ?? null) ? w.id : null;
        if (this.pressed !== null && this.over !== over) {
          this.over = over;
          cx.notify();
        }
      })
      .on_mouse_up("left", (_e, cx) => {
        const from = this.pressed;
        const over = this.over;
        this.pressed = null;
        this.over = null;
        if (from !== null && over === w.id && from !== w.id) {
          const index = spaces().findIndex(s => s.id === w.id);
          if (index !== -1) run("space.move", { id: from, index: index + 1 });
        } else if (from === w.id) run("space.select", { id: w.id });
        cx.notify();
      })
      .on_mouse_down("right", () => this.menu(w))
      .child(
        h_flex()
          .h(rowHeight({ tree }))
          .pl(10)
          .pr(8)
          .gap(10)
          .flex_none()
          .items_center()
          .when(Boolean(tree), el => el.pl(22).child(svg("mods/workspace-chrome/branch.svg").size(13).flex_none().text_color(t.dim)))
          .when(!tree, el => el.child(this.mark(w, ICON, t)))
          .child(v_flex().flex_1().min_w(0)
            .child(div().truncate().text_size(14.5).font_bold().text_color(t.foreground).child(w.name))
            .when(Boolean(tail), (el) => el.child(tail)))
          .when(Boolean(hub), (el) => el.child(hub))
          .when(card && shut, (el) => el.children(this.marks(g_, t)))
          .when(card, (el) => el.child(div().id(`shut-${w.id}`).flex_none().p(5).rounded(6).cursor_pointer().hover((s) => s.bg(t.accent + "1a"))
            .tooltip(shut ? "Show what goes on" : "Hide what goes on")
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click((_e, cx) => {
              cx.stop_propagation();
              shut ? this.shut.delete(w.id) : this.shut.add(w.id);
              localStorage.setItem("spaces.shut", JSON.stringify([...this.shut]));
              cx.notify();
            })
            .child(svg(`mods/workspace-chrome/chevron-${shut ? "right" : "down"}.svg`).size(13).text_color(t.muted)))),
      )
      .when(card && !shut, (el) => el.children(g_.busy.map((a) => this.agentBox(a, w, t)))
        .when(g_.runs.length > 0, (el) => el.child(this.builds(w, g_.runs, g_.busy.length > 0, t)))
        .when(g_.plans.length > 0, (el) => el.child(this.plans(w.id, g_.plans, g_.busy.length > 0 || g_.runs.length > 0, t))));
  }

  compact({ w }, t) {
    return railCell(h_flex()
      .id(`space-${w.id}`)
      .relative()
      .w(RAIL_CELL)
      .h(38)
      .rounded(8)
      .tooltip(w.name)
      .justify_center()
      .items_center()
      .when(w.active, (el) => el.bg(this.color(w, t) + (settings().dark ? "66" : "2b")))
      .when(!w.active, (el) => el.when(Boolean(attention(w)), (e) => e.bg(t[attention(w)] + "24")).hover((s) => s.bg(t.hover)))
      .on_click(() => run("space.select", { id: w.id }))
      .child(this.mark(w, 28, t))
      .children(this.corners(w, t)));
  }

  // Folded: the agents' state in the top corner, a build that runs or failed in the bottom one.
  corners(w, t) {
    const g = this.now?.get(w.id), a = g?.busy[0], r = g?.runs.find((r) => r.state === "run" || r.state === "fail");
    const spot = (child) => div().absolute().right(-3).size(15).rounded(8).bg(t.chrome).flex().items_center().justify_center().child(child);
    const icon = (name, color) => svg(`mods/workspace-chrome/${name}.svg`).size(11).text_color(color);
    return [
      ...(a ? [spot(a.status === "working" ? icon("spinner", t.working).spin(900) : div().size(9).rounded(5).bg(t[a.status])).top(-1)] : []),
      ...(r ? [spot(r.state === "run" ? icon("spinner", t.working).spin(900) : icon("x", t.ansi1)).bottom(-1)] : []),
    ];
  }

  render() {
    const t = theme();
    const collapsed = narrow();
    const palette = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];
    const sp = spaces();
    const ids = new Set(sp.map(p => p.id));
    const kept = Object.fromEntries(Object.entries(shared("space.colors") ?? {}).filter(([id]) => ids.has(id)));
    let changed = Object.keys(kept).length !== Object.keys(shared("space.colors") ?? {}).length;
    for (const p of sp) {
      if (kept[p.id] || p.name === "~") continue;
      const uses = c => Object.values(kept).filter(v => v === c).length;
      kept[p.id] = palette.reduce((best, c) => uses(c) < uses(best) ? c : best);
      changed = true;
    }
    if (changed) setShared("space.colors", kept);
    // For my-agents' dots: each space's color by id.
    const colors = Object.fromEntries(sp.map((s) => [s.id, this.color(s, t)]));
    if (JSON.stringify(colors) !== JSON.stringify(shared("my-spaces.colors") ?? null)) setShared("my-spaces.colors", colors);
    this.now = this.going();
    // Cmd-[ and cmd-] walk the agents in the order shown.
    setAgentOrder([...this.now.values()].flatMap((g) => [...g.busy, ...g.idle]).map((a) => a.address));
    const list = this.grouped(t, collapsed);
    // Bring the active space into view when it, or its place in the list, changes; a row already in view stays put.
    const active = sp.find(p => p.active)?.id;
    if (active !== this.revealed || this.activeAt !== this.revealedAt) {
      this.revealed = active;
      this.revealedAt = this.activeAt;
      if (this.activeAt >= 0) this.scroll.scroll_to_item(this.activeAt);
    }
    return v_flex().size_full().min_h(0).bg(t.chrome).text_size(13)
      .child(h_flex().h(collapsed ? 31 : 42).flex_none().pl(18).pr(13).items_center().justify_between().text_color(t.muted)
        .when(collapsed, el => el.pl(0).pr(0).justify_center())
        .when(!collapsed, el => el.child(div().text_size(17).font_bold().text_color(t.foreground).child("Spaces")))
        .child(div().id("space-new").size(26).flex_none().flex().items_center().justify_center().rounded(6).hover(s => s.bg(t.hover).text_color(t.foreground))
          .on_click(() => run("space.new")).child(svg("mods/workspace-chrome/plus.svg").size(collapsed ? 14 : 17))))
      .when(!collapsed, el => el.child(div().mx(14).mb(4).h(1).flex_none().bg(t.border)))
      .child(v_flex().flex_1().min_h(0).px(collapsed ? 0 : 8).pb(14).gap(collapsed ? 0 : 6).overflow_y_scroll().track_scroll(this.scroll)
        // A block above (another mod's) growing, or the window resizing, shrinks this list and can push the active space out.
        .on_size_change((_size, cx) => { if (this.activeAt >= 0) { this.scroll.scroll_to_item(this.activeAt); cx.notify(); } })
        .on_mouse_up("left", (_e, cx) => { this.pressed = null; cx.notify(); })
        .children(list))
      // Scheduled tasks of no project here, over the usage card.
      .when(!collapsed && this.loose.length > 0, (el) => el.child(div().flex_none().mx(8).mb(2).px(3).py(2).rounded(10).bg(settings().dark ? t.raised : t.background).child(this.plans("loose", this.loose, false, t))))
      .when(collapsed, (el) => el.child(h_flex().h(28).flex_none().items_center().justify_center()
        .child(div().id("unfold").px(8).text_size(13).text_color(t.dim).cursor_pointer().hover((s) => s.text_color(t.foreground)).tooltip("Show the sidebar").on_click(toggleSidebar).child("»"))));
  }
}
