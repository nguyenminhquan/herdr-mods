# Better Sidebar (fork)

A modified copy of [Better Sidebar](https://github.com/munza/herdr-mods/tree/186876d/better-sidebar) 3.10.0 by Tawsif Aqib (munza): spaces with their tabs and agents beneath, Git branches and pull requests, and a footer. This fork adds a Processes tab, folding for each space, full-width agent names and "Open in VS Code".

To rebuild it from scratch, follow the [original recipe](https://github.com/munza/herdr-mods/blob/186876d/better-sidebar/RECIPE.md) first, then make the changes below.

## What you see

- **Tabs:** Spaces, Agents and, on macOS, Processes. Agents and Processes show a count.
- **Space rows:** a chevron at the right end when the space has tabs or agents beneath it. Down is open. Folded, it points right, with the number of hidden agents in a badge before it.
- **Agent rows under a space:** the name alone, using the full width. The original also shows the program's name; here the icon says that. Hovering shows the whole name.
- **Processes:** first "Left behind", what outlived whatever started it, then what each running Claude Code session on this computer started, as trees, then a Hidden group that starts closed. Rows show the command, listening ports, age, memory and CPU.
- **Space menu:** the original's items plus "Open in VS Code" for spaces on this computer.

## How it behaves

- Pressing the chevron folds the space without selecting or dragging it, and the choice is remembered.
- A folded space's agents keep their place in the next-agent order.
- A space whose shown tab is listed beneath it leaves the highlight to that row. Folded, the space row is highlighted.
- Processes refreshes every 3 seconds while its tab is open, and every 15 seconds otherwise to keep the count current. It stops while the window isn't visible.
- Rows can be ticked to kill several at once. Kill opens a dialog first, and leaves alone anything Herdr itself runs under. It asks the process and everything under it to quit (SIGTERM), and offers to force (SIGKILL) those that don't.
- On Linux and Windows the Processes tab isn't there, and a saved choice of it falls back to Spaces.

## Built from

- `mods/better-sidebar/`: the original, with changes in `main.js`, `views/agents.js`, `views/lists.js` and `views/spaces.js`.
- Added: `processes/model.js` (the logic, no Herdr imports), `processes/scan.js` (reads the system), `views/processes.js`, `views/kill-process.js`, and the `eye`, `eye-off` and `x` icons.
- `mods/space-menu/`: a clone of Herdr's `menu` mod with the VS Code item. The sidebar opens it by name, so install both.
- `keys.json`: Cmd+Shift+B toggles the right panel.
- Saved in the mod's `localStorage`: `spaces.folded`, `processes.known` and `processes.hidden`, besides the original's own.
- Programs it runs: `git` and `gh`, as the original does; for Processes `ps`, `awk`, `lsof` and `kill`; for the menu `code`, or `open` on macOS. `gh` is the only one that uses the network.

The layout decides where it shows: blocks with `"mod": "better-sidebar"` and `props.view` set to `lists`, `footer` or `panel-toggle`. Without such a layout, installing it changes nothing on screen.

## Watch out

- `ps -E` prints whole environments, which can hold secrets. `awk` lets only Claude's session id, process id and terminal id through; keep it that way.
- A process id gets reused. Check it together with its start time before sending a signal.
- When a parent ends, macOS hands its children to process 1. The session id in their environment is what ties them back to a session.
- `ps -E` and `/usr/sbin/lsof` are macOS versions. Linux would need its own `processes/scan.js`.
- Pull requests need GitHub's `gh`, signed in. Without it, rows say "PR unavailable".
- On Linux, Herdr itself uses Ctrl+Shift+B to toggle the left sidebar, so pick another key for the right panel.

## Done when

- `node --test tests/*` passes, and `herdr-app check` passes for both mods.
- Folding a space hides its rows and shows how many agents they hold, and it is still folded after a restart.
- With a folded space's tab focused, the space row is highlighted.
- Processes lists a server started by Claude with its port, and Kill ends it after asking.
- Right-clicking a space on this computer offers "Open in VS Code".
