# Workdesk

A Herdr window for working with agents: spaces, agents and processes on the left, terminals in the middle, and Files or Changes on the right when wanted. It uses Herdr's current tab bar and pane headers, so Herdr's updates to them arrive by themselves.

![Workdesk](layouts/workdesk.svg)

## What you see

- **Left, 336px:** a 46px row with the Herdr logo, search and the sidebar button. Below it, Better Sidebar's lists, then its 37px footer.
- **Top:** Herdr's tab bar, 46px high. The active tab and the terminal are one surface with rounded corners. When tabs don't fit, a count on either side lists the hidden ones. Files and Changes are at the right end, then an arrow and a button for each extra panel whose mod is installed.
- **Middle:** the active tab's terminals, each with a 32px header.
- **Right, 368px, hidden at first:** Files, Changes or an extra panel.
- **Theme:** `grovebox` when the system is dark, `paper` when it's light.

## How it behaves

- Files, Changes and the extra buttons open and close the right panel. Each space remembers its choice.
- The arrow folds the extra buttons away, and stays that way. The open panel's button remains, so it can be closed. Files and Changes always show.
- Without any extra panel's mod, there is no arrow and no gap, and nothing is reported missing.
- Cmd+Shift+B shows or hides the right panel. On Linux and Windows, Herdr uses Ctrl+Shift+B for the left sidebar, so pick another key.
- The sidebar button narrows the sidebar to numbers and status marks. `layout.toggle:sidebar` hides it, and the tab bar then shows a button to bring it back.
- Settings > Look has one option, Pane gaps: Off, 4, 8 or 12.

## Built from

- `layouts/workdesk.json`, and `layouts/workdesk.svg` for its picture in Settings.
- `mods/workdesk-panels/`: the extra buttons. `main.js` draws them; `memory.js` reopens a space's extra panel.
- [`better-sidebar`](../better-sidebar) with `props.view` set to `lists` and `footer`, and the [`grovebox`](../grovebox) theme. Both must be installed first; `requires` lists them.
- Herdr's own mods: `workspace-chrome`, `sheet-tabs`, `sheet-pane`, `files` and `changes`. Needs Herdr 0.1.21 or newer.

To add a panel, put a block for its mod in the `panel-body` stack and name it in the `extra-panels` block's `buttons`, with its `label` and `icon`. The layout offers [`notes`](../notes), `todo`, `jira` and [`tools`](../tools) this way. `todo` and `jira` aren't in this repo.

## Watch out

- Keep the ids `sidebar`, `sheet-left-margin`, `sheet`, `main`, `panel` and `panel-body`. Herdr's tab bar and the option look them up by name.
- Keep `panel` hidden in the file, and at least one option with `set`. That is what makes the mods inside it optional; otherwise a missing one stops the layout.
- Herdr's tab bar closes any panel it doesn't know when the space changes. `workdesk-panels` waits 150ms, then opens its own again.
- The buttons block sets its own width with `layout.resize`, since a block can't size itself to its content.
- On Linux and Windows the window buttons belong to Herdr's tab bar, so the extra buttons sit to the right of them.
- If the theme or another mod is missing, Herdr doesn't apply the layout and says why in `layout.error`.
- Below about 330px, the sidebar's three tabs push its + button out of view.
- Better Sidebar's `panel-toggle` block isn't used, because the tab bar has its own buttons. The shortcut therefore calls `layout.toggle:panel`.

## Done when

- `herdr-app do layout.switch --name workdesk` shows it and `herdr-app status` has no errors.
- The sidebar's Spaces, Agents and + are all visible at the default width.
- Files opens on the right, and its button or Cmd+Shift+B closes it.
- Each extra mod that is installed has its button, which opens it; with none, only Files and Changes show and `herdr-app status` has no errors.
- `node --test tests/*` passes, and `herdr-app check` passes for `workdesk-panels`.
- With the sidebar hidden, the terminal keeps a margin and the button to show it appears.
