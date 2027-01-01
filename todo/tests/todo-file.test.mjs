// Run with: node --test todo/tests/*
import { test } from "node:test";
import assert from "node:assert/strict";
import { GROUPS, dropSpot, inGroup } from "../mods/todo/lib.js";
import { addItems, clearDone, editItem, firstText, fromItems, moveItem, parseTodo, removeItem, saveChange, setDone } from "../mods/todo/todo-file.js";

const PR = "https://github.com/acme/web-shop/pull/12";
const SAMPLE = `# My list
Some words of mine.

## Today
- [ ] [web-shop PR #12](${PR})
  ask about the tests
- [x] Reply to Sam

## this week
- [ ] Write the release notes

## Ideas
- [ ] Learn to juggle
- not a checkbox
`;
const ids = (text) => Object.fromEntries(parseTodo(text).map((i) => [i.text, i.id]));
const brief = (text) => parseTodo(text).map((i) => [i.group, i.done, i.text, i.url]);
const ID = ids(SAMPLE);
const without = (text, ...lines) => text.split("\n").filter((l) => !lines.includes(l)).join("\n");

test("items are read with their group, link and check", () => {
  assert.deepEqual(brief(SAMPLE), [
    ["today", false, "web-shop PR #12", PR],
    ["today", true, "Reply to Sam", ""],
    ["week", false, "Write the release notes", ""],
    ["later", false, "Learn to juggle", ""],
  ]);
  assert.deepEqual(brief(""), []);
});

test("a bare link or a sentence with one is read like typed text", () => {
  assert.deepEqual(brief(`- [ ] ${PR}`), [["later", false, "web-shop PR #12", PR]]);
  assert.deepEqual(brief(`## Today\n- [X] Look at ${PR} please`), [["today", true, "Look at please", PR]]);
});

test("a tick changes one character", () => {
  assert.equal(setDone(SAMPLE, ID["Write the release notes"], true), SAMPLE.replace("[ ] Write", "[x] Write"));
  assert.equal(setDone(SAMPLE, ID["Reply to Sam"], false), SAMPLE.replace("[x] Reply", "[ ] Reply"));
  assert.equal(setDone(SAMPLE, "nope", true), SAMPLE);
});

test("an item takes its own lines along", () => {
  const item = `- [ ] [web-shop PR #12](${PR})`, note = "  ask about the tests";
  const moved = moveItem(SAMPLE, ID["web-shop PR #12"], "week", null);
  assert.ok(moved.includes(`- [ ] Write the release notes\n${item}\n${note}\n`));
  assert.equal(without(moved, item, note), without(SAMPLE, item, note));
  assert.equal(removeItem(SAMPLE, ID["web-shop PR #12"]), without(SAMPLE, item, note));
  assert.equal(removeItem(SAMPLE, "nope"), SAMPLE);
});

test("an item moves before another, in any group", () => {
  const moved = moveItem(SAMPLE, ID["Learn to juggle"], "today", ID["Reply to Sam"]);
  assert.deepEqual(parseTodo(moved).filter((i) => i.group === "today").map((i) => i.text), ["web-shop PR #12", "Learn to juggle", "Reply to Sam"]);
  assert.equal(ids(moved)["Learn to juggle"], ID["Learn to juggle"]);
  // Before itself, or an item that's gone: nothing is lost.
  assert.equal(moveItem(SAMPLE, ID["Reply to Sam"], "week", ID["Reply to Sam"]), SAMPLE);
  assert.equal(moveItem(SAMPLE, "nope", "week", null), SAMPLE);
  assert.equal(parseTodo(moveItem(SAMPLE, ID["Reply to Sam"], "week", "nope")).length, 4);
});

test("a missing group gets a heading", () => {
  const made = [{ text: "x", url: "" }];
  assert.equal(addItems(SAMPLE, made, "later"), `${SAMPLE}\n## Later\n- [ ] x\n`);
  assert.equal(addItems("", made, "today"), "## Today\n- [ ] x\n");
});

test("added items go to the end of their group, in order", () => {
  const text = addItems(SAMPLE, [{ text: "one", url: "" }, { text: "two", url: PR }], "today");
  assert.equal(text, SAMPLE.replace("- [x] Reply to Sam\n", `- [x] Reply to Sam\n- [ ] one\n- [ ] [two](${PR})\n`));
  assert.equal(addItems(fromItems([]), [{ text: "x", url: "" }], "week"), "## Today\n\n## This week\n- [ ] x\n\n## Later\n");
});

test("names and links come back the same", () => {
  for (const text of ["a [b] c", "back\\slash", "[x](y)", "\\[x](y)", "* star", "ends with \\", "two  spaces"]) {
    for (const url of ["", "https://x.test/a_(b)", "https://x.test/a b", "https://x.test/a)b", "mailto:sam@x.test"]) {
      const [item] = parseTodo(addItems("", [{ text, url }], "today"));
      assert.deepEqual([item.text, item.url], [text, url]);
    }
  }
  // An item is one line, whatever was pasted.
  assert.deepEqual(brief(addItems("", [{ text: "a\n## b", url: "" }], "today")), [["today", false, "a ## b", ""]]);
});

test("other line endings stay", () => {
  const windows = SAMPLE.replaceAll("\n", "\r\n");
  assert.deepEqual(brief(windows), brief(SAMPLE));
  const ticked = setDone(windows, ID["Write the release notes"], true);
  assert.equal(ticked, windows.replace("[ ] Write", "[x] Write"));
  assert.doesNotMatch(addItems(windows, [{ text: "x", url: "" }], "today"), /[^\r]\n/);
  const cut = SAMPLE.slice(0, -1);
  assert.equal(addItems(cut, [{ text: "x", url: "" }], "week"), cut.replace("release notes\n", "release notes\n- [ ] x\n"));
});

test("repeats are separate items", () => {
  const text = "## Today\n- [ ] same\n- [x] same\n", items = parseTodo(text);
  assert.notEqual(items[0].id, items[1].id);
  assert.equal(removeItem(text, items[1].id), "## Today\n- [ ] same\n");
});

test("an edit changes the item where it is, or moves it to its new group", () => {
  const edit = (id, patch) => editItem(SAMPLE, id, { url: "", group: "today", done: false, ...patch });
  assert.equal(edit(ID["Reply to Sam"], { text: "Call Sam" }), SAMPLE.replace("Reply to Sam", "Call Sam"));
  assert.ok(edit(ID["Reply to Sam"], { text: "Call Sam", group: "week" }).includes("- [ ] Write the release notes\n- [x] Call Sam\n"));
  assert.equal(edit(ID["Learn to juggle"], { text: "Learn to juggle", group: "later" }), SAMPLE);
});

test("an edit to an item that is gone adds it", () => {
  const text = editItem(SAMPLE, "nope", { text: "kept", url: "", group: "today", done: false });
  assert.deepEqual(brief(text).filter((i) => i[2] === "kept"), [["today", false, "kept", ""]]);
  assert.equal(parseTodo(text).length, 5);
});

test("an added item doesn't take over lines that were there", () => {
  const text = "## Today\n  - [ ] call the bank\n  my note\n\n## This week\n- [ ] w\n";
  for (const next of [addItems(text, [{ text: "x", url: "" }], "today"), moveItem(text, ids(text).w, "today", null)]) {
    const item = parseTodo(next).find((i) => i.group === "today");
    assert.ok(removeItem(next, item.id).includes("  - [ ] call the bank\n  my note\n"));
    assert.ok(clearDone(setDone(next, item.id, true)).includes("  - [ ] call the bank\n  my note\n"));
  }
});

test("an edit to one of two alike leaves the other when its own is gone", () => {
  const was = "## Today\n- [ ] call\n\n## Later\n- [ ] call\n", now = "## Today\n\n## Later\n- [ ] call\n";
  const [mine] = parseTodo(was), to = { text: "call Sam", url: "", group: "today", done: false, from: "today", alike: 2 };
  assert.deepEqual(brief(editItem(now, mine.id, to)), [["today", false, "call Sam", ""], ["later", false, "call", ""]]);
  assert.equal(removeItem(now, mine.id, 2), now);
  assert.deepEqual(brief(editItem(was, mine.id, to)), [["today", false, "call Sam", ""], ["later", false, "call", ""]]);
  assert.equal(removeItem(was, mine.id, 2), now);
});

test("an edit leaves an item where it was moved meanwhile, unless it picks a group", () => {
  const moved = moveItem(SAMPLE, ID["Reply to Sam"], "week", null);
  const edit = (group) => parseTodo(editItem(moved, ID["Reply to Sam"], { text: "Call Sam", url: "", group, done: true, from: "today", alike: 1 })).find((i) => i.text === "Call Sam").group;
  assert.equal(edit("today"), "week");
  assert.equal(edit("later"), "later");
});

test("clearing removes only done items", () => {
  assert.equal(clearDone(SAMPLE), without(SAMPLE, "- [x] Reply to Sam"));
});

test("a new file has every group", () => {
  assert.equal(fromItems([]), "## Today\n\n## This week\n\n## Later\n");
  assert.deepEqual(brief(fromItems(parseTodo(SAMPLE))), brief(SAMPLE));
  assert.deepEqual(brief(fromItems([{ text: "old", url: "", done: true }])), [["later", true, "old", ""]]);
});

// Drawn as the panel does: a heading of 30 for each group, then 20 for each item, or for "Nothing here".
function drawn(list) {
  const boxes = new Map();
  let y = 0;
  for (const g of GROUPS) {
    const top = y, mine = inGroup(list, g.id);
    y += 30;
    for (const i of mine) { boxes.set(i.id, { top: y, bottom: y + 20 }); y += 20; }
    if (!mine.length) y += 20;
    boxes.set(g.id, { top, bottom: y });
  }
  return { boxes, end: y };
}

test("from anywhere to anywhere, it ends up at its line and nothing else changes order", () => {
  const text = fromItems([
    { text: "a", group: "today" }, { text: "b", group: "week" }, { text: "c", group: "today", done: true },
    { text: "d", group: "today" }, { text: "e", group: "later" }, { text: "f", group: "later" },
  ]);
  const list = parseTodo(text), { boxes, end } = drawn(list);
  const order = (items, skip) => GROUPS.map((g) => inGroup(items, g.id).map((i) => i.id).filter((i) => i !== skip));
  for (const { id } of list) {
    for (let y = 0; y < end; y += 3) {
      const spot = dropSpot(list, id, y, boxes);
      if (!spot) continue;
      const after = parseTodo(moveItem(text, id, spot.group, spot.before)), group = inGroup(after, spot.group).map((i) => i.id), me = group.indexOf(id);
      if (spot.before) assert.equal(group[me + 1], spot.before, `${id} at ${y}`);
      else if (spot.after) assert.equal(group[me - 1], spot.after, `${id} at ${y}`);
      assert.deepEqual(order(after, id), order(list, id));
      assert.notDeepEqual(order(after), order(list), `${id} at ${y} moves`);
    }
  }
});

// A file whose write is refused when it isn't what was read, like Herdr's writeTextFile.
// `before` runs ahead of each write, as another program would.
function disk(text, before = () => {}) {
  const file = { text, writes: 0 };
  return Object.assign(file, {
    read: async () => file.text,
    write: async (next, expected) => {
      file.writes++;
      before(file);
      if (file.text !== expected) throw new Error("changed");
      file.text = next;
    },
  });
}
const adding = (text) => (list) => addItems(list, [{ text, url: "" }], "today");

test("a change made meanwhile is kept", async () => {
  const file = disk(SAMPLE, (f) => { if (f.writes === 1) f.text = adding("theirs")(f.text); });
  const saved = await saveChange({ ...file, change: adding("mine") });
  assert.equal(saved, file.text);
  assert.deepEqual(parseTodo(saved).filter((i) => i.group === "today").map((i) => i.text).slice(-2), ["theirs", "mine"]);
});

test("nothing to change writes nothing", async () => {
  const file = disk(SAMPLE);
  assert.equal(await saveChange({ ...file, change: (t) => t }), SAMPLE);
  assert.equal(file.text, SAMPLE);
  let writes = 0;
  await saveChange({ read: file.read, write: async () => { writes++; }, change: (t) => t });
  assert.equal(writes, 0);
});

test("a missing file starts empty", async () => {
  const file = disk(null);
  await saveChange({ ...file, change: adding("x") });
  assert.equal(file.text, adding("x")(fromItems([])));
});

test("a failure that isn't a conflict is passed on", async () => {
  let writes = 0;
  const write = async () => { writes++; throw new Error("no space"); };
  await assert.rejects(saveChange({ read: async () => SAMPLE, write, change: adding("x") }), /no space/);
  assert.equal(writes, 1);
});

test("an unreadable file is never written", async () => {
  let writes = 0;
  const read = async () => { throw new Error("too large"); };
  await assert.rejects(saveChange({ read, write: async () => { writes++; }, change: adding("x") }), /too large/);
  assert.equal(writes, 0);
});

test("it gives up in the end", async () => {
  const file = disk(SAMPLE, (f) => { f.text = adding("again")(f.text); });
  await assert.rejects(saveChange({ ...file, change: adding("mine") }), /changed/);
  assert.equal(parseTodo(file.text).filter((i) => i.text === "again").length, 5);
});

test("old items are copied once", () => {
  const old = [{ id: "1", text: "from before", url: "", done: false }];
  assert.deepEqual(brief(firstText({ text: null, moved: false, old })), [["later", false, "from before", ""]]);
  assert.equal(firstText({ text: null, moved: true, old }), fromItems([]));
  assert.equal(firstText({ text: "", moved: false, old }), null);
});
