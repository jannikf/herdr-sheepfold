# Sheepfold

A calm, roomy, lavender window where everything about a project is in one place. The sidebar lists your projects with
their own icons. A project where something is going on becomes a card that holds its agents, its GitHub Actions and
its scheduled tasks, and colour appears only where something needs a look. The terminals lie on one white sheet to
the right, with big tabs that grow out of it.

![Sheepfold](preview.png)

## What you see

Sizes are in px. Colours are Indigo Light, with Indigo Dark in brackets.

**Window.** Two columns: a sidebar 268 wide (44 to 480) in `#eeedff` (`#1d1a38`), a 1 px line `#d8d5f7` (`#37325f`),
and a desk in `#e6e3ff` (`#2a2650`). No title bar; the traffic lights sit in the sidebar at 12, 16. Type is Apple's
system font, terminals keep the person's own font. Text is `#161616` (`#dcdaf0`), quieter `#5f5b80` (`#a5a1c9`),
quietest `#7b77a0` (`#8580ad`). The accent, also used for running, is `#5b4be6` (`#9d8fff`).

**Sidebar, top to bottom**

1. *Header*, 46: a 20 px sheep icon and "Herdr" (semibold), then two 26 px buttons, search and fold.
2. *Spaces*, 42: "Spaces" in 17 px bold and a plus, with a thin line under it. When another machine is added, each
   machine gets a 34 high header: icon, name, a dot (green when connected), plus, chevron.
3. *Projects*, 6 apart, each with corners of 12. The top row is 50 high: a 34 px icon, the name in 14.5 bold, and
   under it in 12 px the branch with commits ahead (green ↑) and behind (red ↓). On the right the pull request as a
   small label (`#42` with a check, spinner or x, or `3 PRs`), then a chevron. A worktree row is 28 high, indented 22.
   - A quiet project is bare. One with something going on is a white card (`#2a2650`) with a faint shadow. The one
     you are in is `#dad5ff` (`#393366`).
   - *Agents:* a rounded box each (corners 8, 7 from the card's sides): the agent's 15 px logo, what it is on in
     12.5 medium on two lines at most, "Started 3m ago" in 11.5, and a 24 high status label.
   - *GitHub Actions:* a heading with a workflow icon, then up to 3 lines of 25 along a thin vertical line, with
     "4m of ~7m" on the right. A running one has a 3 px progress bar under its name. With more than 3 there are two
     lines and "2 more".
   - *Scheduled:* one line, a clock, "3 scheduled", the next task and when it runs, and a chevron.
4. *Scheduled tasks that belong to no project here:* the same line on its own white card.
5. *Usage*, 93: one white card with corners of 10, Claude on the left and Codex on the right. Each has its logo and
   name, two 5 px bars (5h and 7d) with the percentage, and "5h resets in 2h 11m". A small upright mark on each bar
   shows how much of the window's time has passed.
6. *Footer*, 69, with a line above: Settings and Add machine, 28 each. A dot shows after Settings when an update waits.

**Right of the sidebar, top to bottom**

1. *Tabs*, 50. Every tab is 260 x 40, 10 apart: 18 px logo, name in 14, room for a status and a close button. The
   active tab is white (`#16142a`), touches the sheet and curves out into it with a 9 px foot on each side; no line
   between them. The others are pale pills, inset 4 at the top and bottom. On the right: plus, Files, Changes.
2. *The sheet*, white (`#16142a`), corners 11, 8 from the window's sides. It holds the terminals, each with a 30 high
   header (agent, folder, status). Split panes are 1 apart; those without focus are veiled at 0.35. Files and Changes
   open as a side panel in the same sheet, 368 wide (280 to 900).
3. 8 px of desk, then a *status row* of 28: machine, branch, number of agents and how many need you, the palette's
   shortcut, and a sun or moon button.

**Colour schemes.** Indigo is the standard. Meadow (green), Harbor (blue) and Clay (terracotta) have the same roles in
other hues, each light and dark. Running is blue in Meadow and teal in Clay, so it stays apart from done.

## How it behaves

**Agent statuses**

| Status | In its project's card | On its tab | In the folded sidebar |
|---|---|---|---|
| Working | "Running" with a spinner (a turn in 0.9 s), in `#5b4be6` on a tint of itself | spinner | spinner in the top corner |
| Blocked | the whole box turns `#fff3df`; "Needs input" with a speech bubble, `#8a4600` on `#ffe0b0`; "Waiting 3m" | `#b06000` dot | `#b06000` dot |
| Done, not seen yet | "Done" with a check, `#0a6b4c` on `#d9f3e5`; "Finished 3m ago" | `#0b7f5b` dot | `#0b7f5b` dot |
| Idle, or done and seen | not shown | nothing | nothing |

Boxes are sorted blocked, done, working. In dark mode the labels use the theme's own `#f2ae3d`, `#35c794` and
`#9d8fff` on a tint of themselves. An agent with helpers at work says "2 helpers" too. The order of the projects never
changes by itself.

**GitHub.** The label is the pull request of the branch you are on, else the repo's open ones: red when a check
failed, there are conflicts or changes are asked for, amber while checks run, green when they passed. Actions show
while they run or wait, for 15 minutes after passing and up to 3 days after failing. A run that was seen running
posts a notification when it ends.

**Scheduled tasks.** Off until `"scheduled_tasks": true` is in `sheepfold.json`. A task goes with the project whose
repo it uses. Failed ones, and ones that started in the last 10 minutes, show even when the list is folded.

**Usage.** Green; amber from 80 %, or when more than half is used and it is over 10 points ahead of the time; red from
95 %. One notification at 80 % and one at 95 % per window. A reading older than 15 minutes fades.

**Clicks**

- A project: opens it. Right-click: its menu. Drag: moves it. The chevron: folds the card, leaving small status marks.
- An agent's box: its terminal. A pull request, a run or a task: its page on GitHub or claude.ai.
- Claude or Codex in the usage card: that tool's usage page.
- A tab: selects it. Double-click: rename. Drag: move. Right-click: menu. The wheel over the tabs: next or previous.
- Files, Changes: open or close the side panel, which is remembered per project.
- Search: the picker. The fold button: 76 wide on macOS, 44 elsewhere, and back to the width it had.

**Keys.** `⌥⌘L` switches light and dark. All others are Herdr's own.

**What moves.** The white tab shape slides to the new tab in 200 ms, ease-out. A progress bar grows over 600 ms.
Spinners turn. Nothing else moves: switching tabs changes only colours.

**Folded sidebar** (under 160 wide): 28 px icons in 32 x 38 cells. The top corner has the agent's status, the bottom
one a run that is going or failed. The project you are in has a tint of its icon's colour. Under them a », the two
usage logos with their highest percentage, Settings and Add machine. On macOS only the traffic lights are at the top.

## Built from

**The tree** (`layouts/sheepfold.json`): theme `indigo-light` / `indigo-dark`, `background: canvas`,
`titlebar: none`, `traffic_lights: [12, 16]`, `ui_font: .SystemUIFont`, `terminal_padding: [14, 12]`.

```
row, divider 1 "border"
├ sidebar        column, 268 px (44–480), "chrome"
│ ├ brand          my-chrome, 46, moves the window
│ ├ sidebar-lists  > spaces: my-spaces, takes the rest
│ ├ usage          my-usage, 93
│ └ sidebar-footer my-chrome, props { footer: true }, 69
└ work           column, "raised"
  ├ tabs           my-tabs, 50, moves the window
  ├ work-body      row, padding [0, 8]
  │ └ sheet          row, "background", corners 11 outside "raised", divider 1
  │   ├ main           the terminals; header: pane, 30, always; gap 1, focus border in "background", veil 0.35
  │   └ panel          column, 368 (280–900), hidden
  │     └ panel-body     stack: files, changes, both with props { bare: true }
  ├ work-bottom    8, empty
  └ status-row     28: workspace-status, my-appearance (36)
```

**Mods of its own**

| Mod | What it does | Started from |
|---|---|---|
| `my-spaces` | the project list and everything in the cards | Herdr's `spaces` |
| `my-tabs` | the tabs, Files and Changes buttons | Herdr's `tabs` |
| `my-chrome` | the sidebar's header, and its footer with `props.footer` | Herdr's `workspace-chrome` |
| `my-usage` | Claude's and Codex's limits | new |
| `my-appearance` | the sun and moon button | kimmojae's `naps` |

**Shipped mods used:** `pane`, `files`, `changes`, `workspace-status`, `workspace-chrome` (its icons), and `menu`,
`picker`, `new-menu` and `machine-add` when opened.

**From `herdr`:** `spaces`, `agents`, `panes`, `terminals`, `machines`, `layout`, `theme`, `settings`, `props`,
`window`, `updates`, `shared`, `setShared`, `setAgentOrder`, `watchFolder`, `readTextFile`, `appHome`, `nextCommand`,
`checking`, `notify`, `exec`, `hc`, `run`, `openOverlay`.
Main commands run: `space.select`, `space.new`, `space.move`, `pane.focus`, `tab.select`, `tab.close`, `tab.move`,
`tab.rename`, `tab.prev`, `tab.next`, `layout.resize`, `layout.select`, `layout.show`, `layout.hide`, `app.settings`,
`mod.open`.

**Programs run**

- `git`: branch, commits ahead and behind, the repo's address.
- `gh pr list`, `gh run list`, `gh run view`: runs every 20 s while one is going, else every 60 s; pull requests every
  3 minutes, 45 s while checks run.
- `claude -p` with the `get_usage` control request, and `codex app-server` with `account/rateLimits/read`, every 5
  minutes. Neither sends a prompt.
- Only with scheduled tasks on: `claude -p` once an hour, on Haiku, allowed one tool (`RemoteTrigger`, list) and one turn.
  The answer is read from the tool's result in the stream, not from the model.
- `find-icon.sh` looks for an app icon, the icons named in `index.html` or the web manifest (whatever the files are
  called), `apple-touch-icon`, `icon.svg`, favicon or logo in the project;
  `osascript` runs `make-icon.js`, which trims it, makes it 128 px and picks its main colour.
- `open`, for links.

**Files outside the mods:** reads `~/.config/herdr-app/sheepfold.json` (see the README), writes icons to
`~/.config/herdr-app/space-icons/` and the `appearance` line in `settings.json`.

**Art:** the sheep (`my-chrome/herdr.png`) was made with ChatGPT. Sun and moon are from Lucide. The feet of the
tab and the small icons are SVGs in the mods; agents' logos are Herdr's.

## Watch out

- Copy `themes/` and `layouts/sheepfold.png` too, not only the layout and its mods. Without the themes the colours are
  not these.
- Herdr's own font has no bold, so `ui_font` must be the system font or every name looks thin.
- Give every tab the same box, with room kept for the status and the close button, active or not. Anything that comes
  and goes with the active tab makes the others jump. The white shape is one separate element under the tabs.
- Name that shape by space (`tab-shape-<id>`), or it slides across the window when you change project.
- No coloured bars along the left of a card and no underlines on tabs. State is a fill or a label.
- The theme's status colours at low strength look muddy on lavender. The light labels have colours of their own.
- `spaces()` gives new objects on each call. Key what you remember by `id`, never by the object.
- Files written inside `mods/` reload every mod, so made icons go in `space-icons/`.
- Remember which repo a space has. Otherwise scheduled tasks start in the bottom card after each reload and then move.
- On a new install `window()` is null when mods start. Ask again a few seconds later, or usage stays empty for a minute.
- `gh auth switch` changes the account for the whole Mac. Give each call its own `GH_TOKEN`.
- `get_usage` and the scheduled tasks' list are not documented by Anthropic and can stop working. The parts then keep
  their last answer or say so; the rest is unaffected.
- Limits: made and tried on macOS 26 with Herdr 0.1.21 only; icons need `osascript`, so other systems get coloured
  letters. Only GitHub. Only Claude's scheduled tasks, not Codex's. `gh` runs on this Mac, also for projects on another
  machine. A picture put in `space-icons/mine/` shows after a restart.

## Done when

- `herdr-app check` passes for all five mods and `herdr-app status` has no errors.
- Clicking between tabs moves only the white shape. No name, icon or button shifts by a pixel.
- An agent that starts work puts a "Running" box in its project's card. When it asks something the box turns amber and
  says "Needs input". When it finishes while you are elsewhere it says "Done", and that goes once you open it.
- A project with an app icon or favicon shows it within a few seconds; one without shows a coloured letter.
- A push that starts a workflow shows it with a spinner within a minute, and a notification comes when it ends.
- The usage card shows the same percentages as Claude's and Codex's own usage pages.
- With neither `claude` nor `codex` installed, the usage card says so and nothing else breaks.
- Without `sheepfold.json`, `claude` is never asked for scheduled tasks.
- `⌥⌘L` switches everything between light and dark, and all text stays readable in all eight schemes.
- Dragging the sidebar under 160 leaves icons with status marks, and » brings it back.
