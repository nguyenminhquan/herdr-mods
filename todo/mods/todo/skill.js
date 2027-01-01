// The skill that teaches agents about the list: one file of its own, in the folders where
// they look for skills. No Herdr imports, so plain Node can test it.

// Says the file is this mod's. A `todo` skill without it is someone's own: never touched.
export const MARKER = "<!-- Added by Herdr's Todo mod. Disconnect in its panel removes this file. -->";

// `file` is the list's whole path. Agents may read and edit that file without asking, and no other.
export const skillText = (file) => `---
name: todo
description: Reads and changes the user's personal todo list, shown in Herdr's Todo panel. Use when the user says "my todos", "my todo list" or "add a todo", or types /todo. Not for tracking your own work, and not for TODO comments in code.
argument-hint: "[what to add or change]"
allowed-tools:
  - "Read(/${file})"
  - "Edit(/${file})"
---
${MARKER}

The user's todo list is \`${file}\`. Read it, then make the smallest edit that does what they
asked. Change it only when they ask, never to track your own work. With nothing asked, show
what is open.

- Groups are the headings \`## Today\`, \`## This week\` and \`## Later\`. Add to Today unless they
  name another, at the end of the group.
- An item is one line: \`- [ ] text\`, or \`- [ ] [short name](link)\` when there is a link. For
  something in this conversation, such as a pull request, include its link.
- Finished: change \`[ ]\` to \`[x]\`. Delete an item only when they say delete or remove.
- Leave every other line as it is. If the edit fails because the file changed, read it again.
- Afterwards, say in one line what changed.
`;

// Where the skill goes: Claude Code has its own folder, Codex and others share one.
export const skillPlaces = (home, { claude, agents, codex }) => [
  ...(claude ? [`${home}/.claude/skills/todo/SKILL.md`] : []),
  ...(agents || codex ? [`${home}/.agents/skills/todo/SKILL.md`] : []),
];

// `found` is what is in each place now, null for nothing. none: no agents here. off: not
// connected. on: connected. old: some are missing or from another version. taken: someone's
// own. beside: someone's own in one place, and this one in another.
export function skillState(found, wanted) {
  if (!found.length) return "none";
  if (found.some((text) => text !== null && !text.includes(MARKER))) return found.some((text) => text?.includes(MARKER)) ? "beside" : "taken";
  if (found.every((text) => text === null)) return "off";
  return found.every((text) => text === wanted) ? "on" : "old";
}
