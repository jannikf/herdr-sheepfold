// Asks for Claude's scheduled tasks (cloud) once an hour. There is no plain command for it, so a
// one-turn `claude -p` on Haiku calls the list tool and ends (about $0.0007); the answer is read here from
// the stream, never by the model. It loads no settings, MCP servers or CLAUDE.md, and saves no session.
import { exec, notify, window } from "herdr";
import { tasksOf, newlyFailed } from "./plans.js";

const EVERY = 3600000, RETRY = 900000; // after a failed try
const ASK = `PATH="$HOME/.local/bin:/opt/homebrew/bin:$PATH"; cd "$TMPDIR" || exit 3
claude -p "Call RemoteTrigger once with action list. Do nothing else." --model haiku --tools RemoteTrigger --allowedTools RemoteTrigger --max-turns 1 \\
  --strict-mcp-config --mcp-config '{"mcpServers":{}}' --setting-sources "" --system-prompt "You call the one tool you are asked to call." \\
  --no-session-persistence --output-format stream-json --verbose </dev/null 2>/dev/null | grep '"type":"user"'`;

export class Schedule {
  constructor() {
    this.tasks = []; this.at = 0; this.tried = 0;
    try { const k = JSON.parse(localStorage.getItem("schedule") ?? "{}") ?? {}; this.tasks = k.tasks ?? []; this.at = k.at ?? 0; this.tried = k.tried ?? 0; } catch {}
  }

  keep() { localStorage.setItem("schedule", JSON.stringify({ tasks: this.tasks, at: this.at, tried: this.tried })); }

  ask(cx) {
    const now = Date.now();
    if (this.busy || window() === null || now - this.at < EVERY || now - this.tried < RETRY) return;
    this.busy = true;
    this.tried = now;
    this.keep(); // a reload doesn't ask again
    cx.spawn(async (cx) => {
      try {
        const r = await exec("sh", ["-c", ASK], { timeout: 60000 });
        const got = JSON.parse(r.stdout.trim().split("\n")[0]).tool_use_result;
        if (Number(got.status) !== 200) throw new Error(`status ${got.status}`);
        const tasks = tasksOf(JSON.parse(got.json).data);
        for (const t of newlyFailed(this.tasks, tasks)) notify({ title: `${t.name} ${t.suspended ? "was suspended" : "failed"}`, body: "Scheduled task in Claude", level: "error" });
        this.tasks = tasks;
        this.at = Date.now();
        this.keep();
      } catch {} // offline or signed out: the last answer stays
      this.busy = false;
      cx.notify();
    });
  }
}
