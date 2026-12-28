// The person's own settings for Sheepfold: ~/.config/herdr-app/sheepfold.json. Every key can be left out:
// { "github": [{ "folder": "~/work", "account": "me-at-work" }], "scheduled_tasks": true, "colors": { "my-app": "#2f86f0" } }
// Pure: main.js reads the file.

export function configOf(text) {
  let c = null;
  try { c = JSON.parse(text); } catch {}
  if (!c || typeof c !== "object") c = {};
  return { github: Array.isArray(c.github) ? c.github.filter((g) => g?.folder && g?.account) : [],
    scheduled_tasks: c.scheduled_tasks === true, colors: c.colors && typeof c.colors === "object" ? c.colors : {} };
}

/** Which `gh` account a folder's repo goes with: the first rule its folder is in, else "" (the active one). */
export function accountFor(config, folder) {
  const at = `${folder ?? ""}/`;
  for (const g of config.github) {
    const f = String(g.folder).replace(/\/+$/, "");
    // The home folder isn't known here, and can be another machine's: "~" is any /Users/x or /home/x.
    const rest = f === "~" ? "" : f.startsWith("~/") ? f.slice(1) : null;
    const m = rest === null ? null : /^(\/(?:Users|home)\/[^/]+|\/root|~)(?=\/)/.exec(at);
    if (rest === null ? at.startsWith(`${f}/`) : m && at.slice(m[0].length).startsWith(`${rest}/`)) return String(g.account);
  }
  return "";
}
