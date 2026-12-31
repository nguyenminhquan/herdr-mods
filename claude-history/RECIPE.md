# Claude history

Every Claude Code session on this computer in one popup, grouped by Git repo, to find one and pick it up again. Open it from the command palette as "Claude history".

![Claude history](preview.png)

## What you see

A popup 900px wide near the top of the window, on the theme's `popover` color.

- **Header:** "Claude history" with the number of sessions and repos, and Esc on the right. Inside a repo, a back button, the repo's name and its folder.
- **Search:** one 36px field with an `accent` border, and a Background switch at its right end when there are background sessions.
- **Home:** the five newest sessions, then the repos as cards, four in a row, newest first. Sessions whose folder was deleted share a last card, "Folder gone".
- **Session row:** a status mark, the title, then the repo, branch, folder within the repo and age on the right. Below in `dim`, one line each, "First" with the person's first message and "Last" with the session's last one, starting with "You:" or "Claude:". A line that would repeat the title is left out.
- **Status marks:** ○ can be resumed, ● open in Herdr (in the color of the agent's status), a spinner while it works, ◐ running in another terminal.

## How it behaves

- Typing searches every session by title, first message, last prompt, last message, folder, branch and repo. All words must match. Inside a repo it searches that repo.
- Arrow keys move, in two dimensions over the cards. Enter opens. Esc clears the search, then goes back, then closes.
- Opening a session:
  - open in Herdr: jumps to its tab
  - running in another terminal: only says so, since a second copy would write the same conversation
  - folder deleted: only says so, since `claude --resume` needs it
  - otherwise: runs `claude --resume <id>` in a new tab of a space already in that exact folder, or in a new space there
- Background sessions, those a program started with `claude -p` or the SDK, are left out until the switch is on; it is remembered. One that a person resumed counts as theirs. When only background sessions match a search, the list says how many.
- A title is the person's own, else Claude's, else the first prompt.
- Worktrees and subfolders count as their repo.
- Running sessions are checked every 4 seconds while the window is visible.

## Built from

- `mods/claude-history/main.js`: the popup. `scan.py`: finds the sessions and prints JSON; `scan.py live` lists only the running ones.
- It reads `~/.claude/projects/*/*.jsonl` and `~/.claude/sessions/*.json`, and never changes them.
- It runs `python3`, which runs `git` to find each folder's repo and `ps` to check running sessions, and `claude` to resume. It doesn't use the network.
- It keeps titles, first and last messages, folders and branches in `~/.cache/herdr-claude-history/index.json`, so only changed sessions are read again.
- Needs Python 3.7 or newer, Git and Claude Code. Only this computer's sessions are listed, not those on machines added to Herdr.

## Watch out

- These are Claude Code's internal files, not a public format. Treat every field as optional and skip what can't be read.
- Transcripts are large. Check a line's start or a plain substring before parsing it as JSON, and read the branch and the last message from the last 512 KB.
- How a session was started is in each record's `entrypoint`: `cli` or an editor for a person, `sdk-` something for a program.
- Background sessions have no terminal. Leave them out when matching running sessions to Herdr's terminals, or one takes the place of a real one in the same folder.
- Skip prompts that are tool results, meta records or wrapped in tags; those aren't the person's words. Slash commands are, inside `<command-name>`, except those that steer Claude Code itself, such as `/clear` and `/exit`. Skip interruptions, compaction summaries and API errors too.
- A record in `sessions/` can outlive its process, and process ids are reused. Compare start times, with `ps` run under `LC_ALL=C` so its dates don't follow the system's language. On Linux the recorded start may not be a date; then the id has to do.
- Herdr's terminals don't say which session they run. Match by folder, and by title first when several share one.
- A popup sizes to its content, so the list needs a height of its own.

## Done when

- `python3 tests/test_scan.py` passes, and `herdr-app check` passes on the mod folder.
- The newest session is the one last used, and searching for a word from its last prompt finds it.
- Opening a session already open in Herdr goes to its tab; opening an older one resumes it in the right folder.
