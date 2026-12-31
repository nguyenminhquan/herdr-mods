# Workdesk

A Herdr window for working with agents: spaces, agents and processes on the left, terminals in the middle, and Files or Changes on the right when wanted. It uses Herdr's current tab bar and pane headers, so Herdr's updates to them arrive by themselves.

## What you see

- **Left, 336px:** a 46px row with the Herdr logo, search and the sidebar button. Below it, Better Sidebar's lists, then its 37px footer.
- **Top:** Herdr's tab bar, 46px high. The active tab and the terminal are one surface with rounded corners. When tabs don't fit, a count on either side lists the hidden ones. Files and Changes are at the right end.
- **Middle:** the active tab's terminals, each with a 32px header.
- **Right, 368px, hidden at first:** Files or Changes.
- **Theme:** `grovebox` when the system is dark, `paper` when it's light.

## How it behaves

- Files and Changes in the tab bar open and close the right panel. Each space remembers its choice.
- Cmd+Shift+B shows or hides the right panel. On Linux and Windows, Herdr uses Ctrl+Shift+B for the left sidebar, so pick another key.
- The sidebar button narrows the sidebar to numbers and status marks. `layout.toggle:sidebar` hides it, and the tab bar then shows a button to bring it back.
- Settings > Look has one option, Pane gaps: Off, 4, 8 or 12.

## Built from

- `layouts/workdesk.json`, and `layouts/workdesk.svg` for its picture in Settings.
- [`better-sidebar`](../better-sidebar) with `props.view` set to `lists` and `footer`, and the [`grovebox`](../grovebox) theme. Both must be installed first; `requires` lists them.
- Herdr's own mods: `workspace-chrome`, `sheet-tabs`, `sheet-pane`, `files` and `changes`. Needs Herdr 0.1.21 or newer.

## Watch out

- Keep the ids `sidebar`, `sheet-left-margin`, `sheet`, `main`, `panel` and `panel-body`. Herdr's tab bar and the option look them up by name.
- If the theme or a mod is missing, Herdr doesn't apply the layout and says why in `layout.error`.
- Below about 330px, the sidebar's three tabs push its + button out of view.
- Better Sidebar's `panel-toggle` block isn't used, because the tab bar has its own buttons. The shortcut therefore calls `layout.toggle:panel`.

## Done when

- `herdr-app do layout.switch --name workdesk` shows it and `herdr-app status` has no errors.
- The sidebar's Spaces, Agents and + are all visible at the default width.
- Files opens on the right, and its button or Cmd+Shift+B closes it.
- With the sidebar hidden, the terminal keeps a margin and the button to show it appears.
