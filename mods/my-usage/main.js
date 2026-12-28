// Claude's and Codex's limits at the bottom of the sidebar: how much of each window is used,
// as their own command-line tools tell it (usage.js), every five minutes. A tool that isn't installed
// is left out. A click opens the agent's usage page. The layout's block is 93px high: a card with an
// agent per half, two windows each and when the session resets; the week's reset is in the tooltip.
import { View, div, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { exec, window, theme, layout, notify, checking, settings } from "herdr";
import { ASK_CLAUDE, ASK_CODEX, claudeWindows, codexWindows, shown } from "./usage.js";

const AGENTS = [
  { agent: "claude", name: "Claude", ask: ASK_CLAUDE, windows: claudeWindows, page: "https://claude.ai/settings/usage" },
  { agent: "codex", name: "Codex", ask: ASK_CODEX, windows: codexWindows, page: "https://chatgpt.com/codex/settings/usage" },
];
const EVERY = 300000, OLD = 900000; // asked this often; faded when the reading is older than that
const WARN_AT = [95, 80]; // percent used: one notification each per window

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

const used = (w) => w?.percent ?? null;
// Red when nearly spent, amber past 80 % or when it is going faster than the time in its window.
const tone = (t, w) => ((used(w) ?? 0) >= 95 ? t.ansi1 : (used(w) ?? 0) >= 80 || w?.ahead ? t.ansi3 : t.ansi2);
const words = (p) => (p.windows.length
  ? [...p.windows.map((w) => `${p.name} ${w.name}: ${w.figure} used${w.words ? `, ${w.words}` : ""}`), `Read ${new Date(p.at).toTimeString().slice(0, 5)}`].join("\n")
  : `${p.name}: ${p.error ?? "no limits to show: is it signed in to a subscription?"}`);
// When the session (the first window, 5 hours) starts over: "5h resets in 1h 22m".
const resets = (p) => (p.windows[0]?.words ? `${p.windows[0].name} ${p.windows[0].words}` : "");

export default class Usage extends View {
  init(_props, cx) {
    try { this.known = JSON.parse(localStorage.getItem("read") ?? "{}") ?? {}; } catch { this.known = {}; } // agent -> { at, tried, windows, error, missing }
    this.busy = false;
    this.read(cx);
    cx.timer.every(3000, (cx) => { if (!Object.keys(this.known).length) this.read(cx); }); // the window wasn't there yet
    cx.timer.every(60000, (cx) => { this.read(cx); cx.notify(); }); // the time left counts down between readings
  }

  // Asks the ones that are due, side by side. A reload doesn't ask again.
  read(cx) {
    const now = Date.now(), due = AGENTS.filter((a) => now - (this.known[a.agent]?.tried ?? 0) >= EVERY - 1000);
    if (this.busy || checking() || window() === null || !due.length) return;
    this.busy = true;
    cx.spawn(async (cx) => {
      await Promise.all(due.map(async (a) => {
        const was = this.known[a.agent] ?? {}, tried = Date.now();
        try {
          const r = await exec("sh", ["-c", a.ask], { timeout: 20000 });
          if (r.code === 127) this.known[a.agent] = { tried, missing: true };
          else if (r.code !== 0) throw new Error("no answer");
          else this.known[a.agent] = { tried, at: Date.now(), windows: a.windows(r.stdout.trim().split("\n")[0]) };
        } catch (e) { this.known[a.agent] = { ...was, tried, error: String(e?.message ?? e) }; } // the last reading stays
      }));
      localStorage.setItem("read", JSON.stringify(this.known));
      this.warn();
      this.busy = false;
      cx.notify();
    });
  }

  providers() {
    const now = Date.now();
    return AGENTS.filter((a) => this.known[a.agent] && !this.known[a.agent].missing).map((a) => {
      const r = this.known[a.agent];
      return { ...a, at: r.at, error: r.error, old: now - (r.at ?? 0) > OLD, windows: (r.windows ?? []).map((w) => shown(w, now)) };
    });
  }

  // Says it once when a window passes 80 % and once at 95 %, until that window resets.
  warn() {
    let told = {};
    try { told = JSON.parse(localStorage.getItem("told") ?? "{}") ?? {}; } catch {}
    for (const p of this.providers()) for (const w of p.windows) {
      const pct = used(w), level = WARN_AT.find((l) => (pct ?? 0) >= l), key = `${p.agent} ${w.name}`;
      if (!level || !w.resets_at || w.resets_at <= Date.now()) continue;
      const was = told[key]; // a reset time can shift by moments between readings
      if (was && Math.abs(was.resets_at - w.resets_at) < 3600000 && was.level >= level) continue;
      told[key] = { level, resets_at: w.resets_at };
      const limit = { "5h": "5-hour", "7d": "7-day" }[w.name] ?? w.name;
      notify({ title: pct >= 100 ? `${p.name}'s ${limit} limit is used up` : `${p.name} has used ${Math.round(pct)}% of its ${limit} limit`,
        body: w.words ? w.words[0].toUpperCase() + w.words.slice(1) : "", level: level >= 95 ? "error" : "warning", icon: `icons/${p.agent}.svg` });
    }
    localStorage.setItem("told", JSON.stringify(told));
  }

  // One window: its name, how full it is, and the figure.
  bar(t, w, i, old) {
    const pct = used(w);
    return h_flex().id(`bar-${i}`).h(15).gap(5).items_center().text_size(10.5)
      .when(old, (el) => el.opacity(0.6))
      .child(div().w(15).flex_none().text_color(t.dim).child(w.name))
      .child(div().relative().flex_1().h(5).rounded(3).bg(t.selected)
        .when(pct !== null, (el) => el.child(div().absolute().left(0).top(0).h_full().rounded(3).bg(tone(t, w)).w(`${pct}%`)))
        // How far into the window we are: a bar past this mark is being used faster than time passes.
        .when(typeof w.elapsed === "number", (el) => el.child(div().absolute().top(-2).h(9).w(2).rounded(1).bg(t.muted).left(`${Math.min(97, w.elapsed * 100)}%`))))
      .child(h_flex().w(29).flex_none().justify_end().text_color(t.muted).child(w.figure ?? "–"));
  }

  agent(t, p) {
    return v_flex().id(`usage-${p.agent}`).flex_1().min_w(0).px(6).py(5).rounded(8).cursor_pointer()
      .hover((s) => s.bg(t.hover)).tooltip(words(p)).on_click(() => exec("open", [p.page]))
      .child(h_flex().h(19).gap(6).items_center().child(image(`icons/${p.agent}.svg`).size(14).flex_none())
        .child(div().font_semibold().text_size(12).text_color(t.foreground).child(p.name)))
      .when(!p.windows.length, (el) => el.child(div().text_color(t.dim).child(p.error ? "No answer" : "Not signed in")))
      .children(p.windows.map((w, i) => this.bar(t, w, i, p.old)))
      .when(p.windows.length > 0, (el) => el.child(div().h(15).truncate().text_size(10.5).text_color(t.muted).child(resets(p))));
  }

  // The folded sidebar: each logo over its fullest window.
  rail(t, p) {
    const w = [...p.windows].sort((a, b) => (used(b) ?? -1) - (used(a) ?? -1))[0];
    return v_flex().id(`usage-${p.agent}`).w(34).h(46).flex_none().rounded(8).gap(3).items_center().justify_center().cursor_pointer()
      .hover((s) => s.bg(t.hover)).tooltip(words(p)).on_click(() => exec("open", [p.page]))
      .child(image(`icons/${p.agent}.svg`).size(16).flex_none())
      .child(div().text_size(10).text_color(w ? tone(t, w) : t.dim).child(w?.figure ?? "–"));
  }

  render() {
    const t = theme(), folded = narrow(), list = this.providers();
    const card = h_flex().w_full().h_full().rounded(10).text_size(11);
    const box = div().size_full().bg(t.chrome).px(folded ? 0 : 8).py(4);
    if (folded) return box.child(card.items_center().justify_center().children(list.map((p) => this.rail(t, p))));
    card.px(4).gap(4).items_center().bg(settings().dark ? t.raised : t.background);
    if (list.length) return box.child(card.children(list.map((p) => this.agent(t, p))));
    return box.child(card.child(div().px(8).text_color(t.dim).child(AGENTS.every((a) => this.known[a.agent]?.missing) ? "Claude and Codex aren't installed here" : "Reading usage…")));
  }
}
