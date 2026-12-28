// Claude's scheduled tasks as rows: what each is called, whose it is, how it last went, when it runs next.
// Pure: no Herdr here. schedule.js asks for them.

const HOUR = 3600000, MIN = 60000;
const at = (s) => { const n = Date.parse(s ?? ""); return n > 0 ? n : null; };

function reposIn(o, out = new Set()) {
  if (Array.isArray(o)) for (const v of o) reposIn(v, out);
  else if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) {
    const m = typeof v === "string" && /^(url|repo|repository)$/.test(k) && /github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(v);
    if (m) out.add(m[1]); else reposIn(v, out);
  }
  return out;
}

/** The API's triggers, cut down to what is kept: the active ones, and those Claude suspended. */
export function tasksOf(data) {
  return data.filter((t) => t.enabled || t.suspension_reason).map((t) => {
    const s = t.last_run?.status ?? "", status = /SUCCE/.test(s) ? "pass" : /RUNNING|PENDING|QUEUED|STARTED|PROGRESS/.test(s) ? "run" : /FAIL|ERROR|TIME|CANCEL/.test(s) ? "fail" : null;
    return { id: t.id, name: t.name ?? "Scheduled task", repo: [...reposIn(t.job_config), ...reposIn(t.session_request)][0] ?? null,
      cron: (t.cron_expression ?? "").replace(/^CRON_TZ=\S+\s+/, ""), next: at(t.next_run_at), suspended: Boolean(t.suspension_reason),
      status: t.suspension_reason ? "fail" : status, fired: at(t.last_run?.fired_at), ended: at(t.last_run?.finished_at) };
  });
}

/** When a task runs next. Past the time last heard, only every-hour ones can be told; others wait for the next check. */
export function nextRun(task, now) {
  if (!task.next || task.next > now || task.suspended) return task.suspended ? null : task.next;
  return /^\d+ \* \* \* \*$/.test(task.cron) ? task.next + Math.ceil((now - task.next + 1) / HOUR) * HOUR : null;
}

/** When a task last started, while it may still be at it: ten minutes, or until it is known to have ended. */
export function startedAt(task, now) {
  if (task.suspended) return null;
  const next = nextRun(task, now), start = task.next && task.next <= now ? (next ? next - HOUR : task.next) : task.status === "run" || !task.ended ? task.fired : null;
  return start && now - start < 10 * MIN ? start : null;
}

/** "My App: weekly review" in My App's card is "Weekly review"; without a project, what follows the colon. */
export function shortName(name, project) {
  const i = name.indexOf(":"), head = i > 0 ? name.slice(0, i).trim() : "";
  const text = i > 0 && (!project || head.toLowerCase() === project.toLowerCase()) ? name.slice(i + 1).trim() || name : name;
  return text[0].toUpperCase() + text.slice(1);
}

const two = (n) => String(n).padStart(2, "0");
export function when(ms, now) {
  if (!ms) return "";
  const m = Math.max(1, Math.ceil((ms - now) / MIN));
  if (m < 60) return `in ${m}m`;
  const d = new Date(ms), clock = `${two(d.getHours())}:${two(d.getMinutes())}`, today = new Date(now);
  if (d.toDateString() === today.toDateString()) return clock;
  const days = (ms - now) / 86400000;
  return days < 7 ? `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getDay()]} ${clock}` : `${d.getDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getMonth()]}`;
}

/** Tasks as rows, the next to run first. */
export function planRows(tasks, project, now) {
  return tasks.map((t) => ({ ...t, label: shortName(t.name, project), at: nextRun(t, now), started: startedAt(t, now) })).sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity));
}

/** Tasks whose latest run failed, and hadn't when last asked. */
export const newlyFailed = (was, tasks) => tasks.filter((t) => t.status === "fail" && was.some((w) => w.id === t.id && (w.status !== "fail" || w.fired !== t.fired)));
