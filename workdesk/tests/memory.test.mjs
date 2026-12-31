// Reopening each space's extra panel after Herdr's tab bar has closed it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PanelMemory, SETTLE } from "../mods/workdesk-panels/memory.js";

const extras = ["jira", "notes"];
const at = (memory, space, now, time) => memory.step({ space, now, extras, at: time });

test("a space gets its extra panel back, once the tab bar has closed it", () => {
  const m = new PanelMemory();
  assert.deepEqual(at(m, "a", "jira", 0), { changed: true });
  // Off to b: a's panel still shows for a moment, and isn't taken for b's.
  assert.deepEqual(at(m, "b", "jira", 1000), { wait: SETTLE });
  assert.deepEqual(at(m, "b", null, 1050), { wait: SETTLE - 50 });
  assert.deepEqual(at(m, "b", null, 1000 + SETTLE), {});
  assert.deepEqual(m.saved, { a: "jira" });
  // And back.
  assert.deepEqual(at(m, "a", null, 2000), { wait: SETTLE });
  assert.deepEqual(at(m, "a", null, 2000 + SETTLE), { show: "jira", wait: SETTLE });
  assert.deepEqual(at(m, "a", "jira", 2000 + 2 * SETTLE), {});
  assert.deepEqual(m.saved, { a: "jira" });
});

test("Files and Changes are left to the tab bar", () => {
  const m = new PanelMemory({ a: "jira" });
  at(m, "a", "jira", 0);
  // Files opened from the tab bar replaces ours.
  assert.deepEqual(at(m, "a", "files", 10), { changed: true });
  assert.deepEqual(m.saved, {});
  at(m, "b", "files", 1000);
  assert.deepEqual(at(m, "b", "changes", 1000 + SETTLE), {});
  assert.deepEqual(m.saved, {});
});

test("closing it is remembered too", () => {
  const m = new PanelMemory({ a: "notes" });
  at(m, "a", "notes", 0);
  assert.deepEqual(at(m, "a", null, 10), { changed: true });
  at(m, "b", null, 1000);
  at(m, "b", null, 1000 + SETTLE);
  at(m, "a", null, 2000);
  assert.deepEqual(at(m, "a", null, 2000 + SETTLE), {});
});

test("a click wins over a panel still to come back", () => {
  const m = new PanelMemory({ a: "jira" });
  at(m, "b", null, 0);
  at(m, "a", null, 1000);
  assert.deepEqual(m.choose("a", "notes"), { changed: true });
  assert.deepEqual(at(m, "a", "notes", 1010), {});
  assert.deepEqual(m.saved, { a: "notes" });
});

test("a panel whose mod is gone isn't opened", () => {
  const m = new PanelMemory({ a: "gone" });
  at(m, "b", null, 0);
  at(m, "a", null, 1000);
  assert.equal(at(m, "a", null, 1000 + SETTLE).show, undefined);
});

test("the start keeps what the layout shows, and no space does nothing", () => {
  const m = new PanelMemory({ a: "jira" });
  assert.deepEqual(at(m, undefined, "jira", 0), {});
  assert.deepEqual(at(m, "a", "notes", 0), { changed: true });
  assert.deepEqual(m.saved, { a: "notes" });
});
