# Sheepfold

A layout for the [Herdr](https://herdr.dev) desktop app on macOS. Everything about a project is in one place:
its branch, pull request, agents, GitHub Actions and scheduled tasks share one card in the sidebar.

![Sheepfold](preview.png)

[RECIPE.md](RECIPE.md) describes it in enough detail to build it again. The projects in the picture are made up.

## Install

Open the Herdr app once, then:

```sh
git clone https://github.com/jannikf/herdr-sheepfold.git
cd herdr-sheepfold
./sheepfold install
```

Pick Sheepfold in Herdr's Settings, and a colour scheme if you like: Indigo, Meadow, Harbor or Clay, each light and
dark. Your spaces, terminals and other layouts stay as they are, and what the script replaces is backed up first.

- `./sheepfold update` fetches the latest version and installs it.
- `./sheepfold save` copies changes made in Herdr back here.

By hand: copy `layouts/`, `mods/` and `themes/` into `~/.config/herdr-app/`, and merge `keys.json` into the one there.

## What it runs

The mods run these programs on your Mac. `gh`, `claude` and `codex` ask GitHub, Anthropic and OpenAI with the logins
they already have. The mods read no logins and send nothing anywhere else.

| Part | Runs | Needs |
|---|---|---|
| Branches | `git` | |
| Pull requests, GitHub Actions | `gh`, every 20 seconds to 3 minutes | `gh`, signed in |
| Claude and Codex usage | `claude` and `codex`, every 5 minutes, without a prompt | either one, signed in to a subscription |
| Project icons | a search through each project's folder for its icon, `osascript` to resize it | |
| Scheduled tasks, **off by default** | `claude`, once an hour, one small request on Haiku that counts toward your usage | Claude Code, signed in |
| Links | `open` | |

What isn't installed or signed in is left out.

## Settings of your own

All optional, in `~/.config/herdr-app/sheepfold.json`:

```json
{
  "scheduled_tasks": true,
  "github": [
    { "folder": "~/work", "account": "me-at-work" },
    { "folder": "~", "account": "me" }
  ],
  "colors": { "my-app": "#2f86f0" }
}
```

- `github`: which of `gh`'s accounts a folder's projects use, the first match wins. Without it: the active one.
- `colors`: a project's colour when the sidebar is folded, by its space's name in lower case with dashes.
- A picture of your own for a space: `~/.config/herdr-app/space-icons/mine/my-app.png` (or `.svg`), then restart Herdr.

## License

[Apache-2.0](LICENSE). See [NOTICE](NOTICE) for what it was built from.
