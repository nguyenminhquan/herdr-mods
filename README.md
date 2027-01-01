# herdr-mods

My layout, mods and theme for the Herdr desktop app.

| Name | What it is |
|---|---|
| [`grovebox`](grovebox) | Theme: neutral dark gray, with matching panel colors |
| [`better-sidebar`](better-sidebar) | Mod: a fork of [munza's Better Sidebar](https://github.com/munza/herdr-mods) with a Processes tab, folding spaces and "Open in VS Code" ([recipe](better-sidebar/RECIPE.md)). Shows in a layout that uses it, such as `workdesk` |
| [`claude-history`](claude-history) | Mod: find any past Claude Code session on this computer and resume it ([recipe](claude-history/RECIPE.md)) |
| [`notes`](notes) | Mod: a folder of Markdown notes with search and an editor, as a side panel or a window ([recipe](notes/RECIPE.md)) |
| [`scratchpad`](scratchpad) | Mod: write a message in peace, then send it to an agent ([recipe](scratchpad/RECIPE.md)) |
| [`todo`](todo) | Mod: a checklist for today, this week and later, where a pasted link becomes an item with a name, and which your agents can manage ([recipe](todo/RECIPE.md)) |
| [`tools`](tools) | Mod: a window with a timestamp converter, a time zone clock, a JWT reader and signer, and a UUID and password generator ([recipe](tools/RECIPE.md)) |
| [`workdesk`](workdesk) | Layout: `better-sidebar` with Herdr's current look, in `grovebox`, with room for more side panels ([recipe](workdesk/RECIPE.md)) |

## Install with your agent

Give your agent this prompt, with the name of the folder you want:

```text
Read ~/.config/herdr-app/AGENTS.md, then add this mod: https://github.com/nguyenminhquan/herdr-mods/tree/main/<name>
```

For a layout or theme, say that instead of "mod". `workdesk` also needs `better-sidebar` and `grovebox`.

## Install with the script

Open Herdr once first, then:

```bash
git clone https://github.com/nguyenminhquan/herdr-mods.git
cd herdr-mods
./install.sh               # everything
./install.sh workdesk      # or only some, with what they need
```

Switch to the layout with `herdr-app do layout.switch --name workdesk`. Themes appear in Herdr's theme menu. If a mod has shortcuts, the script prints
them for you to add to `~/.config/herdr-app/keys.json`; it doesn't edit that file.

To update, run `git pull && ./install.sh`. A file that would be replaced is first
saved in `~/.cache/herdr-mods-backup`. The script never deletes anything.

## Layout of this repo

Each item has its own folder, and what's inside mirrors `~/.config/herdr-app`:

```text
<name>/
  RECIPE.md        how to rebuild it (mods and layouts)
  preview.png
  keys.json        only this item's shortcuts
  mods/<name>/
  themes/<name>.json
  layouts/<name>.json
  requires         items to install first, one per line
  tests/           if it has any: node --test <name>/tests/*, or python3 for .py
```

Edit files here and run `./install.sh`. The script copies files because Herdr
doesn't live-reload symlinks.

`better-sidebar` is under the Apache License 2.0; see its `LICENSE` and `NOTICE`.
