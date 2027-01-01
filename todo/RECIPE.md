# Todo

A short checklist in three groups, Today, This week and Later, as a side panel or a floating window. Paste a link and press Enter: it becomes an item with a name taken from its address. The list is a Markdown file, and after one click your agents can manage it: "add reply to Sam to my todos".

![Todo](preview.png)

## What you see

- **Header, 40px:** "Todo", how many are open, and "Clear 3 done" when some are. In a window also `Esc close`; drag it by the header.
- **Box:** "Add a todo, or paste a link". Below it, "Add to" with the three groups, the chosen one filled. With a link in the box, another line says what Enter will add: `Enter adds “web-shop #48” · GitHub`.
- **Groups:** always all three, each with a heading and how many are open.
- **Colors:** from the theme. Today is `ansi3`, This week `ansi6` and Later `ansi5`, on the group's dot, heading, count, checkboxes and "Add to" button. Labels of known sites have a tint no group uses: `ansi2`, such as GitHub, `ansi4`, such as Jira, or `ansi1`, such as Slack. Others are gray.
- **Items:** a checkbox and the text. Below it, when there is a link, a small label with the site's name. Pointing at the label shows the whole address. Done items go to the end of their group, struck through.
- **On hover:** move to the next group, edit and delete.
- **Bottom line, 32px:** "Let your agents manage this list" and "Connect agents". Once connected, "Agents connected" and "Disconnect", or "Update" when the skill is from another version of the mod. "Another skill is named “todo”" when someone's own is in the way. Not there when the computer has no agents.
- **When the file can't be read or saved:** the reason, in the theme's `blocked` color, under the box.

## How it behaves

- The groups say when something is meant for. Nothing moves or unchecks by itself when a day or week ends.
- New items go to the group chosen under "Add to", which is remembered. Items from before there were groups are in Later.
- Dragging an item shows a small label with its text under the pointer, fades the item, and draws a 2px line with a dot, in the group's color, where it will land. The heading of the group it is over brightens. Nothing else moves until it is released. No line means nothing would change. Releasing it outside the panel cancels.
- The edit form has the groups too.
- Enter adds what is in the box:
  - a link alone: an item named from it
  - several links alone: one item for each
  - text with a link: the text, with the link attached
  - `[name](link)`: that name, with the link
  - `example.com/page` without `https://` counts as a link; a file name such as `notes.md` doesn't
- Names come from the address alone, so links behind a login work and nothing is fetched. Pull requests, issues, commits and files on GitHub, GitLab and Bitbucket, Jira and Linear issues, Confluence, Notion and Figma pages, Slack messages and Google files have their own forms. Others use the last readable part of the address, or the host.
- Clicking the label opens the link in the browser. Slack links open in Slack's app at the message, when it is installed and signed in to that workspace.
- Double-clicking an item, or its pencil, edits the text and the link. Emptying both deletes it. In a window, Esc first cancels an edit, then closes.
- Cmd+Shift+A on macOS, or Ctrl+Shift+A on Linux, opens and closes the window, ready to type.
- The panel and the window show the same list, in every layout.
- A change made to the file by an agent or an editor shows at once. When both change it at the same moment, both changes are kept.
- An item that is changed or deleted in the file while it is in the edit form is saved as a new one, so nothing typed is lost.

## The file

`~/.config/herdr-app/todo/todo.md`:

```markdown
## Today
- [ ] [web-shop PR #12](https://github.com/acme/web-shop/pull/12)
- [x] Reply to Sam

## This week

## Later
```

- A change touches only the lines it is about. Headings match in any case.
- Checkbox items under no heading, or another one, show in Later.
- Indented lines below an item move and go with it, and aren't shown. Other lines are kept, and aren't shown.
- The list from before there was a file is copied to it once.

## Connecting agents

- "Connect agents" writes one skill, `todo/SKILL.md`, to `~/.claude/skills` for Claude Code when `~/.claude` exists, and to `~/.agents/skills`, which Codex reads, when `~/.agents` or `~/.codex` exists. It changes no settings and no `CLAUDE.md`.
- Then say "add … to my todos", or type `/todo …`, in any project. Agents change the list only when asked.
- The first time, Claude Code asks whether it may use the skill; choose not to be asked again. The skill then lets it read and edit this one file without asking. Every other file asks as before.
- "Disconnect" removes the skill. A skill called `todo` that the mod didn't write is never changed or removed.

## Built from

- `mods/todo/lib.js`: reading the input and naming links. `todo-file.js`: reading, changing and saving the Markdown. `skill.js`: the skill and whether it is there. These have no Herdr imports, so Node can test them. `main.js`: the panel and window. `bound-keys.js`: keeps Esc working after `keys.json` is saved.
- Shared state `todo.moved`: whether the old list, `todo.items`, was copied to the file. The old one stays as a backup.
- In a layout: a block with `"mod": "todo"`.
- It opens web links with `cx.open_url`, and others with `open` or `xdg-open`. To find a Slack workspace's id it reads `root-state.json` of Slack's app, only when a Slack link is clicked. It doesn't use the network itself.

## Watch out

- `herdr-app check` runs `init` for real with empty shared state. Writing the file then would start an empty list and skip the old one, so do nothing with files while `checking()`.
- Herdr drops what a mod asks for in its first moments when its layout is switched to: no answer and no error ever comes, though timers keep going. Wait 50ms before the first read, and never wait for an answer without a limit.
- Give the file its own folder. Watching the app's whole folder wakes the mod for every file in it.
- Save with the text last read as what is expected. When that is refused, make the change again to the new text.
- An item's id comes from its text and link, so it changes when those are edited. Ignore a second Enter while saving, or it is added twice.
- In the skill, the path in `Edit(…)` starts with two slashes: `Edit(//Users/…)`. With one, Claude Code doesn't see it as a whole path and asks every time.
- Show a group's heading even when it is empty, or nothing can be dropped there.
- Start a drag only after the pointer has moved 4px, or every click flashes.
- Follow the pointer with `on_window_mouse_move`, whose events carry each row's box. A release outside the window isn't reported: cancel on the next move without a pressed button.
- Keep the dragged label clear of the line. Drawn over the row, it hides where the item will land.
- Herdr's JavaScript has no `URL`. Take addresses apart by hand, and expect `%` signs that don't decode.
- Match a site by its whole host or a dot before it, or `notgithub.com` passes for GitHub.
- A full stop or closing bracket after a link in a sentence isn't part of it, unless the link opened that bracket.
- Build a `slack://` address only from ids that look like ids.
- With several links in some text, only the first is attached. The others stay in the text.

## Done when

- `node --test tests/*` passes, and `herdr-app check` passes on the mod folder.
- A line added to `todo.md` in an editor appears in the panel, also after switching to another layout and back.
- After "Connect agents", a new Claude Code session in any folder, told "add reply to Sam to my todos", adds it, asking at most whether it may use the skill.
- Pasting a pull request's address and pressing Enter adds an item such as "web-shop PR #12" labeled GitHub, and the label opens it.
- An item dragged from Today onto the Later heading is in Later, also after a restart.
- An item added in the window appears in the panel at once, and is there after a restart.
