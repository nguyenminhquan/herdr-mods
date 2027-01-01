// Run with: node --test todo/tests/*
import { test } from "node:test";
import assert from "node:assert/strict";
import { MARKER, skillPlaces, skillState, skillText } from "../mods/todo/skill.js";

test("the skill names the file and allows only it", () => {
  const text = skillText("/h/todo/todo.md");
  assert.ok(text.startsWith("---\nname: todo\n"));
  assert.ok(text.includes(MARKER));
  assert.ok(text.includes("The user's todo list is `/h/todo/todo.md`."));
  const allowed = text.slice(0, text.indexOf("\n---\n")).split("allowed-tools:\n")[1].split("\n");
  assert.equal(allowed.length, 2);
  for (const rule of allowed) assert.match(rule, /^ {2}- "(Read|Edit)\(\S*\/h\/todo\/todo\.md\)"$/);
});

test("it goes where the agents look", () => {
  const claude = "/h/.claude/skills/todo/SKILL.md", shared = "/h/.agents/skills/todo/SKILL.md";
  assert.deepEqual(skillPlaces("/h", { claude: true }), [claude]);
  assert.deepEqual(skillPlaces("/h", { agents: true }), [shared]);
  assert.deepEqual(skillPlaces("/h", { codex: true }), [shared]);
  assert.deepEqual(skillPlaces("/h", { claude: true, agents: true, codex: true }), [claude, shared]);
  assert.deepEqual(skillPlaces("/h", {}), []);
});

test("its state follows the files", () => {
  const wanted = skillText("/h/todo/todo.md"), older = `${MARKER}\nolder`;
  assert.equal(skillState([], wanted), "none");
  assert.equal(skillState([null, null], wanted), "off");
  assert.equal(skillState([wanted, wanted], wanted), "on");
  assert.equal(skillState([wanted, null], wanted), "old");
  assert.equal(skillState([older, wanted], wanted), "old");
  // Ours beside someone's own: still there to disconnect.
  assert.equal(skillState([wanted, "someone's own"], wanted), "beside");
  assert.equal(skillState([null, "someone's own"], wanted), "taken");
});
