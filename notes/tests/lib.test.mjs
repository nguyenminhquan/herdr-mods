// Paths and settings, and the shell scripts run on a real folder.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ago, clean, folderColors, leaf, title, parent, join, inside, template, editorFrom, listScript, readList, TRASH, topFolder, trashPath } from "../mods/notes/lib.js";

const temp = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "notes-"));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  return dir;
};
const put = (dir, rel, text = "x") => {
  fs.mkdirSync(path.join(dir, parent(rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), text);
};

test("a typed name can't leave the notes folder", () => {
  assert.equal(clean("../../etc/passwd"), "etc/passwd");
  assert.equal(clean("/a//b/ c /./d"), "a/b/c/d");
  assert.equal(clean("..\\x"), "x");
  assert.equal(clean(" .. / . "), "");
});

test("paths are taken apart and put together", () => {
  assert.deepEqual([leaf("a/b.md"), title("a/b.v2.md"), parent("a/b/c.md"), parent("c.md"), join("", "x"), join("a", "x")], ["b.md", "b.v2", "a/b", "", "x", "a/x"]);
  assert.ok(inside("a/b", "a") && inside("a", "a") && !inside("ab", "a"));
});

test("times are short, with the year only when it's another one", () => {
  const now = new Date(2026, 11, 31, 12).getTime(), before = (s) => ago(now - s * 1000, now);
  assert.deepEqual([before(5), before(300), before(7200), before(90000)], ["just now", "5m ago", "2h ago", "yesterday"]);
  assert.equal(ago(new Date(2026, 11, 28, 10).getTime(), now), "Dec 28");
  assert.equal(ago(new Date(2025, 0, 3).getTime(), now), "Jan 3, 2025");
});

test("everything in a top-level folder belongs to it", () => {
  assert.deepEqual([topFolder("Garden", true), topFolder("Garden/old", true), topFolder("Garden/old/Tulips.md"), topFolder("Ideas.md")], ["Garden", "Garden", "Garden", null]);
});

test("up to six folders all have their own color, and then they repeat evenly", () => {
  const names = ["Garden", "Recipes", "Trips", "Work", "Home", "Books", "Ideas", "Journal", "Health", "Música", "買い物", "2026"];
  for (let n = 1; n <= 6; n++) assert.equal(new Set(folderColors(names.slice(0, n)).values()).size, n);
  const count = {};
  for (const c of folderColors([...names, ...names]).values()) { assert.match(c, /^ansi[1-6]$/); count[c] = (count[c] ?? 0) + 1; }
  assert.deepEqual(Object.values(count), [2, 2, 2, 2, 2, 2]);
  // The order they are found in doesn't matter, and a later one changes nothing before it.
  assert.deepEqual(folderColors([...names].reverse()), folderColors(names));
  assert.equal(folderColors(["Garden", "Work"]).get("Garden"), folderColors(["Garden"]).get("Garden"));
});

test("editor settings fall back to Herdr's editor, also from nvim", () => {
  const builtin = { mode: "builtin", app: "code -r {folder} -g {file}", autosave: false };
  assert.deepEqual(editorFrom(null), builtin);
  assert.deepEqual(editorFrom({ mode: "nvim", nvim: "nvim", fold: true }), builtin);
  assert.deepEqual(editorFrom({ mode: "app", app: "zed {file}", autosave: true }), { mode: "app", app: "zed {file}", autosave: true });
});

test("an app's command gets the file and folder as they are, whatever their names", () => {
  const run = (command) => execFileSync("sh", ["-c", template(command), "notes", "/n/it's $HOME.md", "/n/a b"]).toString();
  assert.equal(run("printf '%s|' {folder} {file}"), "/n/a b|/n/it's $HOME.md|");
  assert.equal(run("printf '%s|'"), "/n/it's $HOME.md|");
});

test("the list has every folder and note, and no hidden or other files", (t) => {
  const dir = temp(t);
  for (const f of ["top.md", "a/it's a note.TXT", "a/b/deep.markdown", ".hidden.md", ".git/x.md", "a/photo.png"]) put(dir, f);
  fs.mkdirSync(path.join(dir, "empty"));
  fs.utimesSync(path.join(dir, "top.md"), 1700000000, 1700000000);
  const { folders, notes } = readList(execFileSync("sh", ["-c", listScript(process.platform === "darwin"), "notes", dir]).toString());
  assert.deepEqual(folders.sort(), ["a", "a/b", "empty"]);
  assert.deepEqual(notes.map((n) => n.path).sort(), ["a/b/deep.markdown", "a/it's a note.TXT", "top.md"]);
  assert.deepEqual(notes.find((n) => n.path === "top.md"), { path: "top.md", mtime: 1700000000000, name: "top", dir: "" });
});

test("an empty folder lists nothing, a missing one fails", (t) => {
  const dir = temp(t), run = (d) => spawnSync("sh", ["-c", listScript(process.platform === "darwin"), "notes", d]);
  assert.deepEqual(readList(run(dir).stdout.toString()), { folders: [], notes: [] });
  assert.notEqual(run(path.join(dir, "gone")).status, 0);
});

test("the trash keeps what was deleted, with where it was, and never replaces anything", (t) => {
  const dir = temp(t), data = path.join(dir, "data");
  const trash = (rel) => {
    const abs = path.join(dir, rel);
    return spawnSync("sh", ["-c", TRASH, "notes", abs, trashPath(abs)], { env: { ...process.env, XDG_DATA_HOME: data } }).status;
  };
  const kept = (name) => fs.readFileSync(path.join(data, "Trash/files", name), "utf8");
  put(dir, "50% é.md", "one");
  assert.equal(trash("50% é.md"), 0);
  put(dir, "50% é.md", "two");
  assert.equal(trash("50% é.md"), 0);
  assert.deepEqual([kept("50% é.md"), kept("50% é.md.2")], ["one", "two"]);
  assert.match(fs.readFileSync(path.join(data, "Trash/info/50% é.md.trashinfo"), "utf8"),
    /^\[Trash Info\]\nPath=\/.*\/50%25%20%C3%A9\.md\nDeletionDate=\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\n$/);
  put(dir, "folder/in.md", "three");
  assert.equal(trash("folder"), 0);
  assert.equal(kept("folder/in.md"), "three");
  assert.ok(!fs.existsSync(path.join(dir, "folder")));
  // Nothing to move: it says so and leaves no record.
  assert.notEqual(trash("missing.md"), 0);
  assert.ok(!fs.existsSync(path.join(data, "Trash/info/missing.md.trashinfo")));
});
