// How much of Claude's and Codex's limits is used, asked of their own command-line tools. No prompt is
// sent, so it costs nothing, and no login is read here: each tool signs in by itself.
// Claude: the `get_usage` control request (undocumented). Codex: `codex app-server`, account/rateLimits/read.
// The way to ask comes from kimmojae/herdr-mods (Apache-2.0), jmalicki/herdr-mod-ai-usage and nozikov/herdr-usage-limits (MIT).

const PATHS = 'export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"; cd "${TMPDIR:-/tmp}" || exit 3\n';

export const ASK_CLAUDE = `${PATHS}command -v claude >/dev/null || exit 127
printf '%s\\n' '{"type":"control_request","request_id":"usage","request":{"subtype":"get_usage","skip_behaviors":true}}' |
  claude -p --safe-mode --no-session-persistence --input-format stream-json --output-format stream-json --verbose 2>/dev/null | grep -m1 '"control_response"'`;

// The server stays up while its input is open, so that is held until the answer is there (10 s at most).
export const ASK_CODEX = `${PATHS}c=$(command -v codex) || c=/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex
[ -x "$c" ] || exit 127
o=$(mktemp) || exit 3
{ printf '%s\\n' '{"id":1,"method":"initialize","params":{"clientInfo":{"name":"sheepfold","version":"1.0"}}}' '{"method":"initialized"}' '{"id":2,"method":"account/rateLimits/read"}'
  i=0; while [ $i -lt 50 ] && ! grep -q '"id": *2[,}]' "$o"; do sleep 0.2; i=$((i + 1)); done; } | "$c" app-server >"$o" 2>/dev/null
grep -m1 '"id": *2[,}]' "$o"; s=$?; rm -f "$o"; exit $s`;

const HOUR = 3600000;
const window_ = (name, percent, resets_at, length) => ({ name, percent, resets_at, length });

export function claudeWindows(line) {
  const l = JSON.parse(line).response?.response?.rate_limits;
  if (!l) return [];
  return [["5h", l.five_hour, 5 * HOUR], ["7d", l.seven_day, 168 * HOUR]].filter(([, w]) => typeof w?.utilization === "number")
    .map(([name, w, length]) => window_(name, w.utilization, Date.parse(w.resets_at ?? "") || null, length));
}

export function codexWindows(line) {
  const l = JSON.parse(line).result?.rateLimits;
  return [l?.primary, l?.secondary].filter((w) => typeof w?.usedPercent === "number").map((w) => {
    const h = Math.round((w.windowDurationMins ?? 0) / 60);
    return window_(h >= 24 ? `${Math.round(h / 24)}d` : `${h}h`, w.usedPercent, w.resetsAt ? w.resetsAt * 1000 : null, h * HOUR);
  });
}

export function span(ms) {
  const m = Math.max(1, Math.ceil(ms / 60000));
  return m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}` : `${Math.round(m / 1440)}d`;
}

/** A window as drawn now: past its reset it is empty again, whatever was read before. */
export function shown(w, now) {
  const over = w.resets_at && w.resets_at <= now, percent = over ? 0 : Math.max(0, Math.min(100, w.percent));
  const elapsed = !over && w.resets_at && w.length ? Math.max(0, Math.min(1, 1 - (w.resets_at - now) / w.length)) : null;
  return { ...w, percent, elapsed, over: Boolean(over), figure: `${Math.round(percent)}%`,
    ahead: elapsed !== null && percent >= 50 && percent / 100 > elapsed + 0.1, // used well faster than time passes
    words: over ? "has reset" : w.resets_at ? `resets in ${span(w.resets_at - now)}` : "" };
}
