// Notes: a right-panel block beside Files and Changes, or a window (mod.open).
// One folder of Markdown/text notes (shared "notes.folder", picked once), shown as a
// tree of folders with search. A note opens in Herdr's own editor in place of the
// list, or in another app. New, rename, move (drag onto a folder), delete (to the
// Trash). Plain files: anything else may edit them too.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextareaState, Textarea, TextView, Editor, EditorState } from "gpui-base";
import { appHome, checking, exec, home, readTextFile, writeTextFile, watchFolder, pickFolder, theme, settings, shared, setShared, nextCommand, notify, props, openOverlay, closeOverlay, window as win } from "herdr";
import { EXT, ago, clean, folderColors, leaf, title, parent, join, inside, template, editorFrom, listScript, readList, TRASH, topFolder, trashPath } from "./lib.js";
import { keepBound } from "./bound-keys.js";

// The copy last used. A panel and a window can both show, and both get every key command.
let inUse = null;
// A theme color thinned to a wash, to put behind text.
const wash = (color) => `${color}26`;
const SAVE_DELAY = 700; // the built-in editor saves this long after the last keystroke
const icon = (name) => `mods/notes/${name}.svg`;
const notesFolder = () => shared("notes.folder") || null;
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
};
const pad = (n) => String(n).padStart(2, "0");
function stamp() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}.${pad(d.getMinutes())}`;
}
const tilde = (p) => p && p.startsWith(home()) ? "~" + p.slice(home().length) : p;
const untilde = (p) => p === "~" ? home() : p.startsWith("~/") ? home() + p.slice(1) : p;
const openSettings = () => openOverlay({ mod: "notes", kind: "dialog", width: 520, height: 520, props: { settings: true } });
const mac = () => win()?.platform === "macos";
// A shortcut as it is written on this system: "⌘F" or "Ctrl+F".
const key = (onMac, elsewhere) => (mac() ? onMac : elsewhere);
const apps = () => [
  { name: "VS Code", command: "code -r {folder} -g {file}" },
  { name: "Zed", command: "zed {folder} {file}" },
  { name: "Typora", command: key("open -a Typora {file}", "typora {file}") },
  { name: "Default app", command: key("open {file}", "xdg-open {file}") },
];
const editorSettings = () => editorFrom(shared("notes.editor"));
const logFile = () => `${home()}/.cache/herdr-notes/notes.log`;
// Appends a line to ~/.cache/herdr-notes/notes.log: Herdr keeps no log of mods' errors.
const log = (text) => exec("sh", ["-c", 'mkdir -p "${2%/*}"; printf "%s %s\n" "$(date "+%F %T")" "$1" >> "$2"', "notes", String(text), logFile()]).catch(() => null);
const fail = (text) => { log(`error: ${text}`); return notify({ title: "Notes", body: text, level: "error" }); };
const byName = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });

// Every folder (empty ones too) and every note under dir, skipping hidden ones.
async function listNotes(dir) {
  await exec("mkdir", ["-p", dir]);
  const r = await exec("sh", ["-c", listScript(mac()), "notes", dir]);
  if (r.code !== 0) throw new Error(r.stderr.trim() || "Cannot read the notes folder");
  return readList(r.stdout);
}

export default class Notes extends View {
  init(_props, cx) {
    if (props()?.settings) return this.initSettings(cx);
    this.overlay = props()?.overlay ?? null;
    const cmd = key("cmd", "ctrl"), replaceKey = key("cmd-alt-f", "ctrl-h");
    // Keys inside this panel: a binding's action is a Herdr command, and notes.<command>
    // reaches nextCommand. "NotesPanel > Input" outranks a plain "Input" binding in the
    // panel's fields.
    const everywhere = (keystroke, action, context = "NotesPanel") =>
      [context, `${context} > Input`].map(context => ({ keystroke, action, context }));
    const bind = (cx) => cx.bind_keys([
      ...everywhere(`${cmd}-f`, "notes.find"),
      ...everywhere(replaceKey, "notes.replace"),
      ...everywhere(`${cmd}-s`, "notes.save"),
      // In a window Esc goes back a step at a time, then closes it, from its fields too.
      ...everywhere("escape", "notes.escape", "NotesWindow"),
      // While the cursor sits on a match it jumped to, Enter / Shift+Enter go on through the
      // matches and Esc closes find; typing or a click there ends it (the context goes).
      { keystroke: "enter", action: "notes.find-next", context: "NotesFindNav > Input" },
      { keystroke: "shift-enter", action: "notes.find-prev", context: "NotesFindNav > Input" },
      { keystroke: "escape", action: "notes.find-close", context: "NotesFindNav > Input" },
    ]);
    if (checking()) bind(cx);
    else cx.spawn(async cx => keepBound({ bind: () => bind(cx), read: () => readTextFile(`${appHome()}/keys.json`).catch(() => null), sleep: ms => cx.sleep(ms) })
      .catch(e => log(`keys: ${e?.stack ?? e}`)));
    this.dir = null;
    this.notes = []; this.folders = []; this.loaded = false; this.error = null;
    this.sel = null; this.preview = null; this.previewText = null; this.query = ""; this.hits = null;
    this.naming = null; this.confirm = null; this.hover = null; this.drag = null;
    this.expanded = new Set();
    this.sort = store.get("notes.sort") || "recent";
    this.handle = cx.focus_handle();

    this.search = InputState.new({ placeholder: "Search notes" });
    this.search.on("change", (_e, cx) => { this.query = this.search.value(); this.findText(cx); cx.notify(); });
    this.search.on("submit", (_e, cx) => { const first = this.matches()[0]; if (first) this.open(first.path, cx); });
    this.nameInput = InputState.new({ placeholder: "Name" });
    this.nameInput.on("submit", (_e, cx) => this.commitName(cx));
    for (const field of [this.search, this.nameInput]) field.on("focus", () => { inUse = this; });

    this.useFolder(cx);
    cx.timer.every(60000, cx => cx.notify()); // keep "5m ago" honest
    cx.spawn(async cx => {
      for (;;) {
        const c = await nextCommand();
        // Bound in the window only, so it is the window's whatever was used last.
        if (c === "escape") { if (this.overlay) { this.escape(cx); cx.notify(); } continue; }
        // Given to the one copy Herdr moves the keyboard to.
        if (c === "focus") inUse = this;
        if (!this.dir || (inUse && inUse !== this)) continue;
        if (c === "new") this.startName("note", this.sel ? parent(this.sel) : "");
        else if (c === "new-folder") this.startName("folder", "");
        else if (c === "search") { this.preview = null; this.search.focus(); }
        else if (c === "preview") { if (this.code) this.mdView = !this.mdView; else this.togglePreview(cx); }
        else if (c === "rename" && this.sel) this.startRename(this.sel, false);
        else if (c === "settings") openSettings();
        else if (c === "save" && this.code) this.saveNow(cx);
        else if (c === "find") this.startFind(false, cx);
        else if (c === "replace") this.startFind(true, cx);
        else if (c === "find-next" && this.finding) { this.findNext(1, false, cx); this.focusMatch(); }
        else if (c === "find-prev" && this.finding) { this.findNext(-1, false, cx); this.focusMatch(); }
        else if (c === "find-close" && this.finding) this.closeFind(cx);
        else if (c === "focus") this.handle.focus();
        cx.notify();
      }
    });
    if (this.overlay) {
      inUse = this;
      // Ready to type a name to look for. Herdr gives a new window the keyboard a moment later.
      const focus = () => { if (this.dir && !this.code && !this.naming) this.search.focus(); };
      focus();
      cx.timer.after(150, focus);
    }
  }

  // Undoes the innermost thing that is open. In a window the note and then the window itself too.
  escape(cx) {
    if (this.leaving) this.answerLeave("cancel", cx);
    else if (this.finding) this.closeFind(cx);
    else if (this.naming) this.cancelName(cx);
    else if (this.confirm) this.confirm = null;
    else if (this.drag) this.drag = null;
    else if (this.preview) this.preview = null;
    else if (!this.overlay) return false;
    else if (this.code) this.back(cx);
    else if (this.query) this.search.set_value("");
    else closeOverlay(this.overlay);
    cx.notify();
    return true;
  }

  abs(rel) { return `${this.dir}/${rel}`; }
  rel(abs) { return abs && this.dir && abs.startsWith(this.dir + "/") ? abs.slice(this.dir.length + 1) : null; }

  // --- the folder and the list -------------------------------------------

  // Follows shared "notes.folder": every copy (and every layout) uses the same one.
  useFolder(cx) {
    const dir = notesFolder();
    if (dir === this.dir) return;
    if (this.code) { this.flush(); this.closeNote(); }
    this.dir = dir;
    this.notes = []; this.folders = []; this.loaded = false; this.hits = null; this.naming = null; this.confirm = null;
    this.sel = null; this.preview = null;
    if (dir) {
      try { this.expanded = new Set(JSON.parse(store.get(`notes.expanded:${dir}`) || "[]")); } catch { this.expanded = new Set(); }
      this.sel = store.get(`notes.last:${dir}`) || null;
      this.load(cx);
      this.watch(cx);
    }
    cx.notify();
  }

  chooseFolder(cx) {
    cx.spawn(async cx => {
      const dir = await pickFolder({ prompt: "Keep notes here" });
      if (dir) setShared("notes.folder", dir.replace(/(.)\/+$/, "$1"));
      cx.notify();
    });
  }

  watch(cx) {
    const dir = this.dir;
    cx.spawn(async cx => {
      while (this.dir === dir) {
        try { await watchFolder(dir); } catch { await cx.sleep(10000); }
        if (this.dir === dir) this.load(cx);
      }
    });
  }

  load(cx) {
    if (this.loading) { this.reloadAgain = true; return; }
    this.loading = true;
    const dir = this.dir;
    cx.spawn(async cx => {
      try {
        const { folders, notes } = await listNotes(dir);
        if (dir !== this.dir) return;
        this.notes = notes; this.folders = folders; this.error = null; this.loaded = true;
        if (this.sel && !notes.some(n => n.path === this.sel)) { if (!this.code) this.sel = null; else if (!this.dirty) this.closeNote(); }
        else if (this.code && !this.dirty && !this.writing) {
          // Changed by something else (another editor, an agent): follow it.
          const before = this.disk, path = this.sel;
          const text = await readTextFile(this.abs(path)).catch(() => null);
          if (text !== null && path === this.sel && before === this.disk && !this.dirty && text !== this.disk) {
            this.disk = text; this.code?.set_value(text); this.findArea?.set_value(text); this.findMatches();
          }
        }
        if (this.preview) await this.readPreview();
        if (this.query) this.findText(cx);
      } catch (e) { if (dir === this.dir) { this.error = String(e.message ?? e); this.loaded = true; } }
      finally {
        this.loading = false;
        if (this.reloadAgain) { this.reloadAgain = false; this.load(cx); }
        cx.notify();
      }
    });
  }

  // Full-text search, alongside matching names.
  findText(cx) {
    const q = this.query.trim(), dir = this.dir;
    this.findTask?.cancel();
    if (q.length < 2) { this.hits = null; return; }
    this.findTask = cx.timer.after(200, cx => cx.spawn(async cx => {
      const r = await exec("grep", ["-rlIiF", "--include=*.md", "--include=*.markdown", "--include=*.txt", "--exclude-dir=.*", "--", q, "."], { cwd: dir }).catch(() => null);
      if (q !== this.query.trim() || dir !== this.dir) return;
      this.hits = new Set((r?.stdout ?? "").split("\n").filter(Boolean).map(p => p.replace(/^\.\//, "")));
      cx.notify();
    }));
  }

  sortNotes(list) {
    return [...list].sort(this.sort === "recent"
      ? (a, b) => b.mtime - a.mtime || byName(a.path, b.path)
      : (a, b) => byName(a.name, b.name));
  }

  matches() {
    const q = this.query.trim().toLowerCase();
    return this.sortNotes(this.notes.filter(n => n.path.toLowerCase().includes(q) || this.hits?.has(n.path)));
  }

  // --- folders: open state ---------------------------------------------------

  saveExpanded() { store.set(`notes.expanded:${this.dir}`, JSON.stringify([...this.expanded])); }

  toggle(dir, cx) {
    if (this.expanded.has(dir)) this.expanded.delete(dir); else this.expanded.add(dir);
    this.saveExpanded();
    cx.notify();
  }

  // Opens every folder above a path, so it can be seen.
  reveal(path) {
    for (let d = parent(path); d; d = parent(d)) this.expanded.add(d);
    this.saveExpanded();
  }

  // --- opening a note --------------------------------------------------------

  // In Herdr's editor in place of the list, or in another app.
  open(path, cx) {
    inUse = this;
    const editor = editorSettings();
    if (editor.mode === "builtin") return this.openBuiltin(path, cx);
    this.sel = path; this.confirm = null; this.preview = null;
    store.set(`notes.last:${this.dir}`, path);
    this.reveal(path);
    this.openInApp(editor.app, this.abs(path), this.dir, cx);
  }

  // --- the built-in editor (Herdr's own, in place of the list) ---------------

  openBuiltin(path, cx) {
    if (path === this.sel && this.code) return;
    if (this.mustAsk()) { this.leaving = { path }; return cx.notify(); }
    const token = this.opening = {};
    this.confirm = null; this.preview = null;
    cx.spawn(async cx => {
      await this.flush();
      const text = await readTextFile(this.abs(path)).catch(() => null);
      if (this.opening !== token) return;
      if (text === null) { fail("Could not open that note"); return; }
      this.closeNote();
      const t = theme();
      this.sel = path; this.disk = text; this.dirty = false; this.conflict = null; this.mdView = false;
      this.code = EditorState.new({
        language: path.toLowerCase().endsWith(".txt") ? "text" : "markdown", value: text,
        line_numbers: false, folding: false, soft_wrap: true,
        font_family: settings().font_family, font_size: 13,
        syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6, punctuation: t.dim },
      });
      this.code.on("change", (_e, cx) => this.edited(cx));
      // In a window, ready to type.
      if (this.overlay) { const code = this.code; cx.timer.after(50, () => { if (code === this.code) code.focus(); }); }
      store.set(`notes.last:${this.dir}`, path);
      this.reveal(path);
      cx.notify();
    });
  }

  // Back to the list; the note is saved first.
  back(cx) {
    this.opening = null;
    if (!this.code) return;
    if (this.mustAsk()) { this.leaving = { path: null }; return cx.notify(); }
    cx.spawn(async cx => {
      await this.flush();
      if (this.conflict) return cx.notify(); // stay: the person must choose
      this.closeNote();
      if (this.overlay) this.handle.focus();
      cx.notify();
    });
  }

  // Unsaved changes, and nothing saves them by itself: leaving the note asks first.
  mustAsk() { return Boolean(this.code && this.dirty && !editorSettings().autosave); }

  // The answer to "unsaved changes": save, discard, or stay. Then go where the person was going.
  answerLeave(choice, cx) {
    const leaving = this.leaving;
    this.leaving = null;
    if (!leaving || choice === "cancel") return cx.notify();
    const go = () => { if (leaving.path) this.openBuiltin(leaving.path, cx); else { this.closeNote(); if (this.overlay) this.handle.focus(); cx.notify(); } };
    if (choice === "discard") { this.saveTask?.cancel(); this.dirty = false; return go(); }
    cx.spawn(async cx => {
      await this.write();
      if (this.conflict || this.dirty) return cx.notify(); // not saved: stay with the note
      go();
      cx.notify();
    });
  }

  saveNow(cx) {
    if (!this.code) return;
    this.saveTask?.cancel();
    cx.spawn(async cx => { await this.write(); cx.notify(); });
  }

  leaveBar(t) {
    const btn = (id, label, primary, choice) => div().id(id).h(24).px(10).flex().flex_none().items_center().rounded(6).cursor_pointer().text_size(11.5)
      .bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : t.foreground).hover(s => s.opacity(0.85))
      .on_click((_e, cx) => this.answerLeave(choice, cx)).child(label);
    return h_flex().flex_none().px(12).py(8).gap(6).items_center().bg(t.raised).border_b(1).border_color(t.border)
      .child(div().flex_1().min_w(0).text_size(12).child(`Save changes to "${title(this.sel)}"?`))
      .child(btn("leave-cancel", "Cancel", false, "cancel"))
      .child(btn("leave-discard", "Discard", false, "discard"))
      .child(btn("leave-save", "Save", true, "save"));
  }

  // Closes the built-in editor (the note stays selected in the list).
  closeNote() {
    this.leaving = null;
    this.endFind();
    this.saveTask?.cancel();
    this.code?.release();
    this.code = null; this.disk = null; this.dirty = false; this.conflict = null; this.mdView = false;
  }

  edited(cx) {
    if (!this.code) return;
    const wasDirty = this.dirty;
    this.dirty = this.code.value() !== this.disk;
    this.saveTask?.cancel();
    if (this.dirty && editorSettings().autosave) this.saveTask = cx.timer.after(SAVE_DELAY, cx => cx.spawn(async cx => { await this.write(); cx.notify(); }));
    if (wasDirty !== this.dirty) cx.notify();
  }

  // Saves only if the file on disk is still what was last read or written.
  async write() {
    if (!this.code || this.conflict) return;
    const path = this.sel, file = this.abs(path), text = this.code.value();
    if (text === this.disk) { this.dirty = false; return; }
    this.writing = true;
    try {
      await writeTextFile(file, text, this.disk);
      if (path === this.sel && this.code) { this.disk = text; this.dirty = this.code.value() !== text; }
    } catch {
      if (path === this.sel && this.code) this.conflict = "Changed on disk since you opened it";
    } finally { this.writing = false; }
  }

  async flush() {
    this.saveTask?.cancel();
    if (this.code && this.dirty) await this.write();
  }

  resolve(keepMine, cx) {
    cx.spawn(async cx => {
      const path = this.sel, current = await readTextFile(this.abs(path)).catch(() => null);
      if (path !== this.sel || !this.code) return;
      if (keepMine) {
        const mine = this.code.value();
        try { await writeTextFile(this.abs(path), mine, current); this.disk = mine; this.dirty = false; this.conflict = null; }
        catch { fail("Still could not save; try again"); }
      } else {
        this.disk = current ?? ""; this.conflict = null; this.dirty = false; this.code.set_value(this.disk); this.findArea?.set_value(this.disk); this.findMatches();
      }
      cx.notify();
    });
  }

  async close() { if (inUse === this) inUse = null; await this.flush(); }

  // --- find & replace in a note --------------------------------------------
  // Herdr's editor can't select or scroll from a script, so while the find bar is
  // open the note is edited in a plain text box that can: each match is selected.

  // ⌘F / ⌥⌘F: the find bar in an open note, else the notes search box.
  startFind(replace, cx) {
    if (!this.code) { if (this.dir) { this.preview = null; this.search.focus(); } return cx.notify(); }
    this.mdView = false;
    if (!this.findInput) {
      this.findInput = InputState.new({ placeholder: "Find in note" });
      this.findInput.on("change", (_e, cx) => { this.findMatches(); this.findIndex = -1; this.findNext(1, true, cx); cx.notify(); });
      this.findInput.on("submit", (e, cx) => { this.findNext(e?.shift ? -1 : 1, false, cx); this.focusMatch(); cx.notify(); });
      this.replaceInput = InputState.new({ placeholder: "Replace with" });
      this.replaceInput.on("submit", (_e, cx) => this.replaceOne(cx));
    }
    if (!this.findArea) {
      this.findArea = TextareaState.new({ value: this.code.value() });
      this.findArea.set_soft_wrap(true);
      this.findArea.on("change", (_e, cx) => {
        if (!this.code || this.findArea.value() === this.code.value()) return;
        this.findNav = false;
        this.code.set_value(this.findArea.value()); this.edited(cx); this.findMatches(); cx.notify();
      });
    }
    this.finding = true; this.findNav = false; this.findLine = 0;
    if (replace) this.replacing = true;
    this.findMatches();
    const field = replace && this.findInput.value() ? this.replaceInput : this.findInput;
    field.set_selected_range({ start: 0, end: field.value().length });
    field.focus();
    cx.notify();
  }

  endFind() {
    this.findArea?.release();
    this.findArea = null; this.finding = false; this.findNav = false; this.replacing = false; this.findHits = []; this.findIndex = -1;
  }

  closeFind(cx) { this.endFind(); this.handle.focus(); cx.notify(); }

  findMatches() {
    const q = this.findInput?.value() ?? "";
    const text = this.code?.value() ?? "";
    this.findHits = [];
    if (!q) return;
    const hay = this.findCase ? text : text.toLowerCase(), needle = this.findCase ? q : q.toLowerCase();
    for (let i = hay.indexOf(needle); i !== -1 && this.findHits.length < 10000; i = hay.indexOf(needle, i + needle.length)) this.findHits.push(i);
    if (this.findIndex >= this.findHits.length) this.findIndex = this.findHits.length - 1;
  }

  // Selects the next (dir 1) or previous (-1) match; `stay` keeps the current one when it still fits.
  findNext(dir, stay = false, cx) {
    const n = this.findHits?.length ?? 0;
    if (!n || !this.findArea) { this.findIndex = -1; return; }
    this.findIndex = stay && this.findIndex >= 0 ? Math.min(this.findIndex, n - 1) : ((this.findIndex + dir) % n + n) % n;
    this.showMatch(this.findHits[this.findIndex], this.findInput.value().length, cx);
  }

  // Selects a match in the middle of the view. The text box only scrolls as far as its
  // selection needs, so it first selects a spot half a view past the match (the way the
  // jump goes), then, a frame later, the match: the view stops with the match centered.
  showMatch(start, len, cx) {
    const text = this.code?.value() ?? "";
    const line = text.slice(0, start).split("\n").length;
    const down = line >= (this.findLine ?? 0);
    this.findLine = line;
    const half = Math.max(3, Math.floor(((this.panelHeight ?? 600) - (this.replacing ? 160 : 120)) / 21 / 2));
    let spot = start;
    for (let i = 0; i < half; i++) {
      if (down) { const next = text.indexOf("\n", spot + 1); if (next === -1) { spot = text.length; break; } spot = next; }
      else { const prev = text.lastIndexOf("\n", spot - 1); if (prev <= 0) { spot = 0; break; } spot = prev; }
    }
    const seq = this.findSeq = (this.findSeq ?? 0) + 1;
    this.findArea.set_selected_range({ start: spot, end: spot });
    const select = () => { if (seq === this.findSeq && this.findArea) this.findArea.set_selected_range({ start, end: start + len }); };
    if (cx) cx.timer.after(40, select); else select();
  }

  // Puts the keyboard in the note on the current match (selected), in "jumping" mode.
  focusMatch() {
    if (!this.findArea || this.findIndex < 0) return;
    this.findNav = true;
    this.findArea.focus();
  }

  // Puts new text in both the find box and the note, as an edit (saved like typing).
  setNoteText(text, cx) {
    this.findArea?.set_value(text);
    this.code.set_value(text);
    this.edited(cx);
    this.findMatches();
  }

  replaceOne(cx) {
    if (!this.findHits?.length) return;
    if (this.findIndex < 0) this.findNext(1, false, cx);
    const q = this.findInput.value(), rep = this.replaceInput.value(), start = this.findHits[this.findIndex];
    const text = this.code.value();
    this.setNoteText(text.slice(0, start) + rep + text.slice(start + q.length), cx);
    // On to the first match after the replacement.
    const after = this.findHits.findIndex(h => h >= start + rep.length);
    this.findIndex = (after === -1 ? 0 : after) - 1;
    this.findNext(1, false, cx);
    cx.notify();
  }

  replaceAll(cx) {
    const q = this.findInput.value();
    if (!q || !this.findHits?.length) return;
    const count = this.findHits.length, rep = this.replaceInput.value();
    const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), this.findCase ? "g" : "gi");
    this.setNoteText(this.code.value().replace(re, () => rep), cx);
    this.findIndex = -1;
    notify({ title: "Notes", body: `Replaced ${count} match${count === 1 ? "" : "es"}`, level: "success", timeout: 3000 });
    cx.notify();
  }

  findBar(t) {
    const q = this.findInput.value(), n = this.findHits?.length ?? 0;
    // The match's line, since the text box shows its selection only while it has the keyboard.
    const at = this.findIndex >= 0 ? this.findHits[this.findIndex] : -1;
    const line = at >= 0 ? (this.code?.value() ?? "").slice(0, at).split("\n").length : 0;
    const count = !q ? "" : n ? `${at >= 0 ? this.findIndex + 1 : "–"} of ${n}${line ? ` · line ${line}` : ""}` : "No matches";
    const field = (state) => Input.new(state).flex_1().min_w(0).h(28).px(8).rounded(6).border_1().border_color(t.input).bg(t.background).text_size(12.5).text_color(t.foreground);
    const textBtn = (id, label, onClick, on = false) => div().id(id).h(26).px(8).flex().flex_none().items_center().rounded(6).cursor_pointer().text_size(11.5)
      .when(on, el => el.bg(t.selected)).text_color(on ? t.foreground : t.muted).hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => onClick(cx)).child(label);
    return v_flex().flex_none().px(10).py(6).gap(6).border_b(1).border_color(t.border).bg(t.chrome)
      .child(h_flex().gap(4).items_center()
        .child(field(this.findInput))
        .child(div().flex_none().text_right().text_size(11).text_color(q && !n ? t.blocked : t.dim).child(count))
        .child(textBtn("find-case", "Aa", cx => { this.findCase = !this.findCase; this.findMatches(); this.findIndex = -1; this.findNext(1, true, cx); cx.notify(); }, this.findCase))
        .child(this.iconButton("find-prev", "chevron-up", "Previous match (Shift+Enter)", cx => { this.findNext(-1, false, cx); this.focusMatch(); cx.notify(); }, t))
        .child(this.iconButton("find-next", "chevron-down", "Next match (Enter)", cx => { this.findNext(1, false, cx); this.focusMatch(); cx.notify(); }, t))
        .child(this.iconButton("find-replace", "pencil", `Replace (${key("⌥⌘F", "Ctrl+H")})`, cx => { this.replacing = !this.replacing; cx.notify(); }, t, this.replacing))
        .child(this.iconButton("find-close", "close", "Close (Esc)", cx => this.closeFind(cx), t)))
      .when(Boolean(this.replacing), el => el.child(h_flex().gap(4).items_center()
        .child(field(this.replaceInput))
        .child(textBtn("replace-one", "Replace", cx => this.replaceOne(cx)))
        .child(textBtn("replace-all", "All", cx => this.replaceAll(cx)))));
  }

  // Runs the app's command. It may keep running (an editor that waits): after a
  // second it's left alone; a quick failure is reported with its output.
  openInApp(command, file, dir, cx) {
    const log = `${home()}/.cache/herdr-notes/open.log`;
    const script = `mkdir -p "\${3%/*}"; ( ${template(command)} ) >"$3" 2>&1 & pid=$!; sleep 1; if kill -0 $pid 2>/dev/null; then exit 0; fi; wait $pid; code=$?; [ $code -eq 0 ] || cat "$3"; exit $code`;
    cx.spawn(async cx => {
      const r = await exec("sh", ["-c", script, "notes", file, dir, log], { cwd: dir, timeout: 10000 }).catch(e => ({ code: 1, stdout: String(e), stderr: "" }));
      if (r.code !== 0) fail(`Could not open it with "${command}": ${(r.stdout + r.stderr).trim() || `exit ${r.code}`}`);
      cx.notify();
    });
    cx.notify();
  }

  // The rendered note, in place of the tree.
  togglePreview(cx) {
    if (this.preview) { this.preview = null; return cx.notify(); }
    if (!this.sel) return;
    this.preview = this.sel;
    cx.spawn(async cx => { await this.readPreview(); cx.notify(); });
  }

  async readPreview() {
    const path = this.preview;
    const text = await readTextFile(this.abs(path)).catch(() => null);
    if (path === this.preview) this.previewText = text ?? "*This note is gone.*";
  }

  // --- new, rename, move, delete ---------------------------------------------

  // kind: "note" | "folder"; inDir: the folder it goes in ("" = top).
  startName(kind, inDir) {
    this.naming = { kind, in: inDir }; this.confirm = null; this.preview = null;
    const prefix = inDir ? inDir + "/" : "";
    this.nameInput.set_value(prefix);
    this.nameInput.set_selected_range({ start: prefix.length, end: prefix.length });
    this.nameInput.focus();
  }

  startRename(path, isDir) {
    this.naming = { kind: isDir ? "rename-folder" : "rename", path }; this.confirm = null; this.preview = null;
    const name = isDir ? path : path.replace(EXT, "");
    this.nameInput.set_value(name);
    this.nameInput.set_selected_range({ start: name.lastIndexOf("/") + 1, end: name.length });
    this.nameInput.focus();
  }

  cancelName(cx) { this.naming = null; this.handle.focus(); cx.notify(); }

  exists(rel) { return exec("test", ["-e", this.abs(rel)]).then(r => r.code === 0); }

  // Moves or renames a note or folder; the selection and an open note follow.
  async move(from, to, isDir) {
    if (!to || to === from) return false;
    if (isDir && inside(to, from)) { fail("A folder can't go inside itself"); return false; }
    if (await this.exists(to)) { fail(`"${to}" already exists`); return false; }
    if (parent(to)) await exec("mkdir", ["-p", this.abs(parent(to))]);
    const r = await exec("mv", ["-n", this.abs(from), this.abs(to)]);
    if (r.code !== 0) { fail(r.stderr.trim() || "Move failed"); return false; }
    const re = (p) => inside(p, from) ? to + p.slice(from.length) : p;
    if (this.sel && inside(this.sel, from)) { this.sel = re(this.sel); store.set(`notes.last:${this.dir}`, this.sel); }
    this.notes = this.notes.map(n => inside(n.path, from) ? { ...n, path: re(n.path), name: title(re(n.path)), dir: parent(re(n.path)) } : n);
    this.folders = this.folders.map(re);
    if (isDir) this.expanded = new Set([...this.expanded].map(re));
    this.reveal(isDir ? join(to, "x") : to);
    return true;
  }

  // Drag and drop: a note or folder dropped on a folder ("" = the top).
  dropInto(drag, dir, cx) {
    if (!drag || parent(drag.path) === dir || drag.path === dir) return;
    cx.spawn(async cx => {
      if (await this.move(drag.path, join(dir, leaf(drag.path)), drag.dir) && dir) { this.expanded.add(dir); this.saveExpanded(); }
      this.load(cx);
      cx.notify();
    });
  }

  commitName(cx) {
    const naming = this.naming;
    if (!naming) return;
    this.naming = null;
    cx.spawn(async cx => {
      try {
        let rel = clean(this.nameInput.value());
        if (naming.kind === "note") {
          if (!rel || rel === naming.in) rel = join(naming.in, stamp());
          if (!EXT.test(rel)) rel += ".md";
          if (await this.exists(rel)) return fail(`"${rel}" already exists`);
          if (parent(rel)) await exec("mkdir", ["-p", this.abs(parent(rel))]);
          await writeTextFile(this.abs(rel), rel.toLowerCase().endsWith(".txt") ? "" : `# ${title(rel)}\n\n`, null);
          this.notes = [...this.notes, { path: rel, mtime: Date.now(), name: title(rel), dir: parent(rel) }];
          this.open(rel, cx);
        } else if (naming.kind === "folder") {
          if (!rel || rel === naming.in) return;
          if (await this.exists(rel)) return fail(`"${rel}" already exists`);
          const r = await exec("mkdir", ["-p", this.abs(rel)]);
          if (r.code !== 0) return fail(r.stderr.trim() || "Could not make the folder");
          this.folders = [...this.folders, rel];
          this.reveal(join(rel, "x"));
        } else if (naming.kind === "rename-folder") {
          await this.move(naming.path, rel, true);
        } else {
          if (!rel) return;
          if (!EXT.test(rel)) rel += naming.path.match(EXT)?.[0] ?? ".md";
          await this.move(naming.path, rel, false);
        }
      } catch (e) { fail(String(e.message ?? e)); }
      finally { if (naming.kind !== "note") this.handle.focus(); this.load(cx); cx.notify(); }
    });
  }

  remove(path, isDir, cx) {
    this.confirm = null;
    cx.spawn(async cx => {
      const abs = this.abs(path);
      let r;
      if (mac()) {
        // To the Trash, so a mistake can be undone from Finder.
        const target = `${home()}/.Trash/${isDir ? leaf(path) : title(path)} ${stamp()}${isDir ? "" : path.match(EXT)?.[0] ?? ""}`;
        r = await exec("mv", ["-n", abs, target]).catch(e => ({ code: 1, stderr: String(e) }));
      } else {
        // The desktop's own trash command, else the same by hand. Never for good.
        r = await exec("gio", ["trash", abs]).catch(() => null);
        if (r?.code !== 0) r = await exec("sh", ["-c", TRASH, "notes", abs, trashPath(abs)]).catch(e => ({ code: 1, stderr: String(e) }));
      }
      if (r.code !== 0) fail(r.stderr.trim() || "Delete failed");
      else {
        if (this.sel && inside(this.sel, path)) { this.closeNote(); this.sel = null; }
        if (this.preview && inside(this.preview, path)) this.preview = null;
        this.notes = this.notes.filter(n => !inside(n.path, path));
        this.folders = this.folders.filter(f => !inside(f, path));
        for (const d of [...this.expanded]) if (inside(d, path)) this.expanded.delete(d);
        this.saveExpanded();
      }
      this.load(cx);
      cx.notify();
    });
  }

  // --- the settings dialog (this mod opened as an overlay with { settings: true }) ---

  initSettings(cx) {
    this.dialog = true;
    this.draft = editorSettings();
    this.focusedInput = "folder";
    const input = (key, value, placeholder, onChange) => {
      const state = InputState.new({ value, placeholder });
      state.on("change", (_e, cx) => { onChange(state.value()); this.dialogError = null; cx.notify(); });
      state.on("submit", (_e, cx) => this.saveSettings(cx));
      state.on("focus", (_e, cx) => { this.focusedInput = key; cx.notify(); });
      state.on("blur", (_e, cx) => { if (this.focusedInput === key) this.focusedInput = null; cx.notify(); });
      return state;
    };
    this.folderText = tilde(notesFolder() ?? `${home()}/Notes`);
    this.folderInput = input("folder", this.folderText, "~/Notes", v => { this.folderText = v; });
    this.appInput = input("app", this.draft.app, "code -r {folder} -g {file}", v => { this.draft.app = v; });
    this.folderInput.focus();
    cx.timer.after(300, () => this.folderInput.focus());
  }

  dialogFolder() { return untilde(this.folderText.trim()).replace(/(.)\/+$/, "$1"); }

  browse(cx) {
    cx.spawn(async cx => {
      const dir = await pickFolder({ prompt: "Keep notes here" });
      if (dir) { this.folderText = tilde(dir.replace(/(.)\/+$/, "$1")); this.folderInput.set_value(this.folderText); this.dialogError = null; }
      cx.notify();
    });
  }

  // Checks the folder (made if missing), saves the editor, then every Notes panel follows.
  saveSettings(cx) {
    const dir = this.dialogFolder();
    if (!dir.startsWith("/")) { this.dialogError = "Use a full path for the folder, like ~/Notes"; return cx.notify(); }
    const editor = { ...this.draft, app: this.draft.app.trim() };
    if (editor.mode === "app" && !editor.app) { this.dialogError = "Give the app's command, or pick one above it"; return cx.notify(); }
    if (!editor.app) editor.app = editorFrom(null).app;
    this.saving = true; cx.notify();
    cx.spawn(async cx => {
      const r = await exec("sh", ["-c", 'if [ -e "$1" ] && [ ! -d "$1" ]; then echo "That is a file, not a folder"; exit 1; fi; mkdir -p "$1"', "notes", dir])
        .catch(e => ({ code: 1, stdout: "", stderr: String(e) }));
      this.saving = false;
      if (r.code !== 0) { this.dialogError = (r.stdout + r.stderr).trim() || "Could not use that folder"; return cx.notify(); }
      if (dir !== notesFolder()) setShared("notes.folder", dir);
      if (JSON.stringify(editor) !== JSON.stringify(editorSettings())) setShared("notes.editor", editor);
      closeOverlay(props().overlay);
    });
  }

  settingsView(t) {
    const p = props() ?? {};
    const current = notesFolder();
    const changed = this.dialogFolder() !== current;
    const d = this.draft, appMode = d.mode === "app", builtinMode = d.mode === "builtin";
    const btn = (id, label, primary, onClick) => h_flex().id(id).h(32).px(14).items_center().rounded(8).flex_none()
      .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
      .text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5).font_medium().cursor_pointer()
      .hover(s => s.opacity(0.88)).on_click((_e, cx) => onClick(cx)).child(label);
    const label = (text) => div().pt(16).pb(7).text_size(11.5).text_color(t.dim).child(text);
    const hint = (text) => div().pt(6).text_size(11.5).text_color(t.dim).child(text);
    const field = (key, state) => Input.new(state).h(36).px(10).rounded(9).border_1()
      .border_color(this.focusedInput === key ? t.accent : t.input).bg(t.background).text_size(12.8).text_color(t.foreground);
    const segment = (id, text, on, onClick) => div().id(id).flex_1().h(28).flex().items_center().justify_center().rounded(6).cursor_pointer().text_size(12.5)
      .when(on, el => el.bg(t.raised).border_1().border_color(t.input)).text_color(on ? t.foreground : t.muted)
      .hover(s => s.text_color(t.foreground)).on_click((_e, cx) => { onClick(); this.dialogError = null; cx.notify(); }).child(text);
    const chip = (a) => div().id(`app-${a.name}`).h(24).px(9).flex().items_center().rounded(12).cursor_pointer().text_size(11.5)
      .border_1().border_color(d.app === a.command ? t.accent : t.input).text_color(d.app === a.command ? t.foreground : t.muted)
      .hover(s => s.text_color(t.foreground)).on_click((_e, cx) => { d.app = a.command; this.appInput.set_value(a.command); cx.notify(); }).child(a.name);
    const sw = (key, text) => h_flex().id(`switch-${key}`).pt(12).gap(10).items_center().cursor_pointer()
      .on_click((_e, cx) => { d[key] = !d[key]; cx.notify(); })
      .child(div().w(30).h(18).flex_none().rounded(9).p(2).flex().when(Boolean(d[key]), el => el.justify_end()).bg(d[key] ? t.accent : t.raised).border_1().border_color(d[key] ? t.accent : t.input)
        .child(div().size(12).rounded(6).bg(d[key] ? t.accent_foreground : t.muted)))
      .child(div().text_size(12.5).child(text));
    return v_flex().id("notes-settings").size_full().min_h(0).p(18).bg(t.popover).text_color(t.foreground).text_size(13)
      .child(h_flex().items_center()
        .child(div().flex_1().text_size(15).font_semibold().child("Notes settings"))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      // Folder
      .child(label("Notes folder"))
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().min_w(0).child(field("folder", this.folderInput)))
        .child(btn("settings-browse", "Browse…", false, cx => this.browse(cx))))
      .child(hint(changed
        ? "Every .md and .txt file in it, subfolders too, becomes a note. A missing folder is created. Nothing is moved."
        : "Every .md and .txt file in it, subfolders too, is a note."))
      // Editor
      .child(label("Editor"))
      .child(h_flex().p(2).gap(2).rounded(8).border_1().border_color(t.border)
        .child(segment("mode-builtin", "Herdr editor", builtinMode, () => { d.mode = "builtin"; }))
        .child(segment("mode-app", "Another app", appMode, () => { d.mode = "app"; })))
      .when(builtinMode, el => el
        .child(hint(`Herdr's own editor, in the panel in place of the list: Markdown highlighting, find (${key("⌘F", "Ctrl+F")}), Preview (${key("⌘E", "Ctrl+E")}), and it asks before overwriting a note changed elsewhere.`))
        .child(sw("autosave", "Save automatically as you type"))
        .child(hint(d.autosave ? "Saved 0.7 s after you stop typing." : `Save with ${key("⌘S", "Ctrl+S")} or the Save button; leaving a note with changes asks first.`)))
      .when(appMode, el => el
        .child(h_flex().pt(16).pb(7).gap(6).items_center()
          .child(div().flex_1().text_size(11.5).text_color(t.dim).child("Open notes with"))
          .children(apps().map(chip)))
        .child(field("app", this.appInput))
        .child(hint("{file} is the note, {folder} the notes folder; without {file}, the note goes at the end.")))
      .child(div().flex_1())
      .when(Boolean(this.dialogError), el => el.child(div().pb(10).text_size(12).text_color(t.blocked).child(this.dialogError)))
      .child(h_flex().gap(8).items_center()
        .when(Boolean(current) && mac(), el => el.child(div().id("settings-reveal").text_size(12).text_color(t.muted).cursor_pointer()
          .hover(s => s.text_color(t.foreground)).on_click(() => exec("open", [current])).child("Show in Finder")))
        .child(div().flex_1())
        .child(btn("settings-cancel", "Cancel", false, () => closeOverlay(p.overlay)))
        .child(btn("settings-save", this.saving ? "Saving…" : "Save", true, cx => this.saveSettings(cx))));
  }

  // --- drawing ---------------------------------------------------------------

  iconButton(id, name, tip, onClick, t, active = false) {
    return div().id(id).size(24).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer()
      .text_color(active ? t.accent : t.muted).hover(s => s.bg(t.hover).text_color(t.foreground))
      .tooltip(tip)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); inUse = this; onClick(cx); })
      .child(svg(icon(name)).size(14));
  }

  button(id, label, primary, onClick, t) {
    return div().id(id).h(30).px(14).flex().items_center().justify_center().rounded(7).cursor_pointer().text_size(12.5)
      .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
      .text_color(primary ? t.solid_foreground : t.foreground).hover(s => s.opacity(0.88))
      .on_click((_e, cx) => onClick(cx)).child(label);
  }

  header(t, ...children) {
    return h_flex().h(42).flex_none().pl(14).pr(8).gap(2).items_center().border_b(1).border_color(t.border)
      .on_mouse_down("left", () => { this.onHeader = true; }).children(children);
  }

  setup(t) {
    return v_flex().flex_1().min_h(0).items_center().justify_center().gap(10).px(24).text_color(t.dim)
      .child(svg(icon("folder")).size(32).text_color(t.border))
      .child(div().text_size(13.5).font_semibold().text_color(t.foreground).child("Where should notes live?"))
      .child(div().text_size(12).text_center().child("Pick a folder. Every .md and .txt file in it is a note; new notes are saved there."))
      .child(v_flex().pt(6).gap(8).w(200)
        .child(this.button("notes-pick", "Choose folder…", true, cx => this.chooseFolder(cx), t))
        .child(this.button("notes-default", "Use ~/Notes", false, () => setShared("notes.folder", `${home()}/Notes`), t)));
  }

  nameRow(t) {
    const k = this.naming.kind;
    const label = { note: "New note", folder: "New folder", rename: "Rename or move note", "rename-folder": "Rename or move folder" }[k];
    const verb = k === "note" || k === "folder" ? "create" : "rename";
    return v_flex().px(8).pt(8).pb(4).gap(4).flex_none()
      .child(div().text_size(11).text_color(t.dim).child(`${label} · a/b puts it in folder a`))
      .child(Input.new(this.nameInput).h(30).px(8).rounded(6).border_1().border_color(t.accent).bg(t.background).text_size(12.5).text_color(t.foreground))
      .child(div().text_size(10.5).text_color(t.dim).child(`Enter to ${verb} · Esc to cancel`));
  }

  confirmRow(id, text, onYes, t) {
    const btn = (bid, label, danger, onClick) => div().id(bid).h(24).px(10).flex().items_center().rounded(6).cursor_pointer().text_size(11.5)
      .bg(danger ? t.blocked : t.raised).text_color(danger ? t.background : t.foreground).hover(s => s.opacity(0.85))
      .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); }).child(label);
    return h_flex().id(id).min_h(40).flex_none().px(10).py(6).gap(6).items_center().rounded(7).bg(t.selected)
      .child(div().flex_1().min_w(0).text_size(12).child(text))
      .child(btn(`${id}-no`, "Cancel", false, cx => { this.confirm = null; cx.notify(); }))
      .child(btn(`${id}-yes`, "Delete", true, onYes));
  }

  // Shared by note and folder rows: hover tracking, and drag (press on one row,
  // release on another: the item goes into that row's folder).
  draggable(row, path, isDir, dropDir, t) {
    const d = this.drag;
    const target = d && this.hover === path && d.path !== path && parent(d.path) !== dropDir && !inside(dropDir, d.path);
    return row
      .when(target, el => el.bg(t.selected).border_1().border_color(t.accent))
      .hover(s => s.bg(t.hover))
      .on_hover((on, cx) => { if (on) this.hover = path; else if (this.hover === path) this.hover = null; cx.notify(); })
      .on_mouse_down("left", () => { this.drag = { path, dir: isDir }; })
      .on_mouse_up("left", (_e, cx) => {
        const drag = this.drag; this.drag = null;
        if (drag && drag.path !== path) { cx.stop_propagation(); this.dropInto(drag, dropDir, cx); }
      });
  }

  folderRow(d, depth, t) {
    if (this.confirm?.path === d) {
      const count = this.notes.filter(n => inside(n.path, d)).length;
      return this.confirmRow(`confirm-${d}`, `Delete "${leaf(d)}"${count ? ` and its ${count} note${count > 1 ? "s" : ""}` : ""}?`, cx => this.remove(d, true, cx), t);
    }
    const open = this.expanded.has(d), hovered = this.hover === d && !this.drag;
    return this.draggable(h_flex().id(`dir-${d}`).h(30).flex_none().pl(6 + depth * 16).pr(4).gap(6).items_center().rounded(7).cursor_pointer(), d, true, d, t)
      .on_click((_e, cx) => this.toggle(d, cx))
      .child(svg(icon(open ? "chevron-down" : "chevron-right")).size(12).flex_none().text_color(t.dim))
      .child(svg(icon(open ? "folder-open" : "folder")).size(14).flex_none().text_color(t[this.colors.get(topFolder(d, true))]))
      .child(div().flex_1().min_w(0).truncate().text_size(13).child(leaf(d)))
      .when(hovered, el => el
        .child(this.iconButton(`new-in-${d}`, "plus", "New note here", cx => { this.startName("note", d); cx.notify(); }, t))
        .child(this.iconButton(`newdir-in-${d}`, "folder-plus", "New folder here", cx => { this.startName("folder", d); cx.notify(); }, t))
        .child(this.iconButton(`rename-${d}`, "pencil", "Rename or move", cx => { this.startRename(d, true); cx.notify(); }, t))
        .child(this.iconButton(`delete-${d}`, "trash", "Delete folder", cx => { this.confirm = { path: d, dir: true }; cx.notify(); }, t)));
  }

  noteRow(n, depth, t, showDir) {
    if (this.confirm?.path === n.path) return this.confirmRow(`confirm-${n.path}`, `Delete "${n.name}"?`, cx => this.remove(n.path, false, cx), t);
    const hovered = this.hover === n.path && !this.drag, selected = this.sel === n.path;
    const color = t[this.colors.get(topFolder(n.path))] ?? t.muted;
    return this.draggable(h_flex().id(`note-${n.path}`).h(40).flex_none().pl(showDir ? 10 : 6 + depth * 16 + 18).pr(4).gap(6).items_center().rounded(7).cursor_pointer()
        .when(selected, el => el.bg(wash(color))), n.path, false, n.dir, t)
      .on_click((_e, cx) => this.open(n.path, cx))
      .child(svg(icon("note")).size(14).flex_none().text_color(color))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(div().truncate().text_size(13).font_medium().child(n.name))
        .child(div().truncate().text_size(11).text_color(t.dim).child(`${showDir && n.dir ? n.dir + " · " : ""}${ago(n.mtime)}`)))
      .when(hovered, el => el
        .child(this.iconButton(`preview-${n.path}`, "eye", "Preview", cx => { this.sel = n.path; this.preview = n.path; this.readPreview().then(() => cx.notify()); }, t))
        .child(this.iconButton(`rename-${n.path}`, "pencil", "Rename or move", cx => { this.startRename(n.path, false); cx.notify(); }, t))
        .child(this.iconButton(`delete-${n.path}`, "trash", "Delete", cx => { this.confirm = { path: n.path }; cx.notify(); }, t)));
  }

  // Folders first (A–Z), then notes (by the chosen sort); an open folder's contents under it.
  tree(dir, depth, out, t) {
    const dirs = new Set(this.folders.filter(f => parent(f) === dir));
    for (const n of this.notes) for (let d = n.dir; d; d = parent(d)) if (parent(d) === dir) { dirs.add(d); break; }
    for (const d of [...dirs].sort((a, b) => byName(leaf(a), leaf(b)))) {
      out.push(this.folderRow(d, depth, t));
      if (this.expanded.has(d)) this.tree(d, depth + 1, out, t);
    }
    for (const n of this.sortNotes(this.notes.filter(n => n.dir === dir))) out.push(this.noteRow(n, depth, t, false));
    return out;
  }

  // A note in Herdr's editor: back, title and save state, preview, rename, delete.
  noteView(t) {
    const state = this.conflict ? "Not saved" : this.dirty ? (editorSettings().autosave ? "Editing…" : "Unsaved") : "Saved";
    const showSave = this.dirty && !this.conflict;
    return v_flex().flex_1().min_h(0).overflow_hidden()
      .child(this.header(t,
        div().id("notes-back").w(22).flex_none().cursor_pointer().text_color(t.muted).hover(s => s.text_color(t.foreground))
          .tooltip("All notes").on_click((_e, cx) => this.back(cx)).child("←"),
        v_flex().flex_1().min_w(0)
          .child(div().truncate().font_semibold().text_size(13).child(title(this.sel)))
          .child(div().truncate().text_size(10.5).text_color(this.conflict ? t.blocked : this.dirty ? t.ansi3 : t.ansi2).child(`${parent(this.sel) ? parent(this.sel) + " · " : ""}${state}`)),
        showSave ? div().id("notes-save").h(24).px(10).mr(4).flex().flex_none().items_center().rounded(6).cursor_pointer().text_size(11.5)
          .bg(t.solid).text_color(t.solid_foreground).hover(s => s.opacity(0.88)).tooltip(`Save (${key("⌘S", "Ctrl+S")})`)
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => this.saveNow(cx)).child("Save") : div(),
        this.iconButton("notes-find", "search", `Find in note (${key("⌘F", "Ctrl+F")})`, cx => this.finding ? this.closeFind(cx) : this.startFind(false, cx), t, Boolean(this.finding)),
        this.iconButton("notes-md-preview", "eye", `${this.mdView ? "Edit" : "Preview"} (${key("⌘E", "Ctrl+E")})`, cx => { this.mdView = !this.mdView; cx.notify(); }, t, this.mdView),
        this.iconButton("notes-rename", "pencil", "Rename or move (F2)", cx => { this.startRename(this.sel, false); cx.notify(); }, t),
        this.iconButton("notes-delete", "trash", "Delete", cx => { this.confirm = { path: this.sel }; cx.notify(); }, t)))
      .when(Boolean(this.leaving), el => el.child(this.leaveBar(t)))
      .when(Boolean(this.naming), el => el.child(this.nameRow(t)))
      .when(this.confirm?.path === this.sel, el => el.child(div().p(6).flex_none()
        .child(this.confirmRow("confirm-open", `Delete "${title(this.sel)}"?`, cx => this.remove(this.sel, false, cx), t))))
      .when(Boolean(this.finding && this.findInput && !this.mdView), el => el.child(this.findBar(t)))
      .when(Boolean(this.conflict), el => el.child(h_flex().px(14).py(8).gap(10).items_center().flex_none().bg(t.raised).border_b(1).border_color(t.border).text_size(12)
        .child(div().flex_1().min_w(0).text_color(t.blocked).child(`${this.conflict}.`))
        .child(div().id("conflict-reload").cursor_pointer().text_color(t.accent).on_click((_e, cx) => this.resolve(false, cx)).child("Load theirs"))
        .child(div().id("conflict-keep").cursor_pointer().text_color(t.accent).on_click((_e, cx) => this.resolve(true, cx)).child("Keep mine"))))
      .child(this.mdView
        ? v_flex().id("notes-md-body").flex_1().min_h(0).overflow_y_scrollbar().px(16).py(12).text_size(13)
            .child(TextView.markdown(`md-${this.sel}`, this.code.value()))
        : this.finding && this.findArea
          ? div().id("find-area").flex_1().min_h(0).pl(12).pr(8).pt(8)
              .when(Boolean(this.findNav), el => el.key_context("NotesFindNav"))
              .on_mouse_down("left", (_e, cx) => { if (this.findNav) { this.findNav = false; cx.notify(); } })
              .child(Textarea.new(this.findArea).size_full().font_family(settings().font_family).text_size(13).text_color(t.foreground))
          : div().flex_1().min_h(0).pl(12).pt(8).child(Editor.new(this.code).size_full()));
  }

  previewView(t) {
    return v_flex().flex_1().min_h(0).overflow_hidden()
      .child(this.header(t,
        div().id("preview-back").w(22).flex_none().cursor_pointer().text_color(t.muted).hover(s => s.text_color(t.foreground))
          .tooltip("Back to the notes").on_click((_e, cx) => { this.preview = null; cx.notify(); }).child("←"),
        v_flex().flex_1().min_w(0)
          .child(div().truncate().font_semibold().text_size(13).child(title(this.preview)))
          .child(div().truncate().text_size(10.5).text_color(t.dim).child(`${parent(this.preview) ? parent(this.preview) + " · " : ""}Preview`)),
        this.iconButton("preview-edit", "pencil", "Edit", cx => { const p = this.preview; this.preview = null; this.open(p, cx); }, t)))
      .child(v_flex().id("notes-preview-body").flex_1().min_h(0).overflow_y_scrollbar().px(16).py(12).text_size(13)
        .child(TextView.markdown(`preview-${this.preview}`, this.previewText ?? "")));
  }

  listView(t) {
    const searching = Boolean(this.query.trim());
    this.colors = folderColors([...this.folders.map(f => topFolder(f, true)), ...this.notes.map(n => topFolder(n.path))].filter(Boolean));
    const rows = searching ? this.matches().map(n => this.noteRow(n, 0, t, true)) : this.tree("", 0, [], t);
    return v_flex().flex_1().min_h(0).overflow_hidden()
      .child(this.header(t,
        div().flex_1().font_semibold().child("Notes"),
        this.overlay ? div().pr(6).text_size(11).text_color(t.dim).child("Esc close") : div(),
        this.iconButton("notes-settings", "settings", `Notes settings (${key("⌘,", "Ctrl+,")})`, () => openSettings(), t),
        this.iconButton("notes-new-folder", "folder-plus", `New folder (${key("⌘⇧N", "Ctrl+Shift+N")})`, cx => { this.startName("folder", ""); cx.notify(); }, t),
        this.iconButton("notes-new", "plus", `New note (${key("⌘N", "Ctrl+N")})`, cx => { this.startName("note", ""); cx.notify(); }, t)))
      .child(h_flex().mx(8).mt(8).h(30).flex_none().px(8).gap(6).items_center().rounded(7).border_1().border_color(t.input).bg(t.background)
        .child(svg(icon("search")).size(13).flex_none().text_color(t.dim))
        .child(Input.new(this.search).flex_1().h_full().text_size(12.5).text_color(t.foreground)))
      .when(Boolean(this.naming), el => el.child(this.nameRow(t)))
      // Releasing a drag on empty space moves it to the top level.
      .child(v_flex().id("notes-list").flex_1().min_h(0).overflow_y_scrollbar().p(6).gap(1)
        .on_mouse_up("left", (_e, cx) => { const drag = this.drag; this.drag = null; if (drag) this.dropInto(drag, "", cx); })
        .children(rows)
        .when(rows.length === 0, el => el.child(v_flex().p(10).gap(6).text_size(12).text_color(t.dim)
          .child(this.error ? this.error : !this.loaded ? "Loading notes…" : searching ? "No notes match." : "No notes yet.")
          .when(this.loaded && !searching && !this.error && !this.naming, el => el.child(
            div().id("notes-first").text_color(t.accent).cursor_pointer().hover(s => s.opacity(0.8))
              .on_click((_e, cx) => { this.startName("note", ""); cx.notify(); }).child("Create a note")))))
        .when(Boolean(this.drag) && !searching && this.hover !== null, el => el.child(div().flex_none().h(36).mt(4).flex().items_center().justify_center().rounded(7)
          .border_1().border_color(t.border).text_size(11).text_color(t.dim).child("Drop here for the top level"))))
      .child(h_flex().h(30).flex_none().px(12).gap(8).items_center().border_t(1).border_color(t.border).text_size(11).text_color(t.dim)
        .child(div().id("notes-path").flex_1().min_w(0).truncate().cursor_pointer().hover(s => s.text_color(t.foreground))
          .tooltip("Notes settings").on_click(() => openSettings())
          .child(`${this.notes.length} note${this.notes.length === 1 ? "" : "s"} · ${tilde(this.dir)}`))
        .child(div().id("notes-sort").cursor_pointer().hover(s => s.text_color(t.foreground))
          .on_click((_e, cx) => { this.sort = this.sort === "recent" ? "name" : "recent"; store.set("notes.sort", this.sort); cx.notify(); })
          .child(this.sort === "recent" ? "Recent" : "A–Z")));
  }

  render(cx) {
    if (this.dialog) return this.settingsView(theme());
    if (notesFolder() !== this.dir) this.useFolder(cx);
    if (this.code && editorSettings().mode !== "builtin") { this.flush(); this.closeNote(); }
    const t = theme();
    return v_flex().id("notes").key_context(this.overlay ? "NotesPanel NotesWindow" : "NotesPanel").track_focus(this.handle).size_full().min_h(0).overflow_hidden()
      // A layout whose panel has its own frame asks for `bare`; a window has one too.
      .when(!props()?.bare && !this.overlay, el => el.rounded(10).border_1().border_color(t.border))
      .on_size_change((size, _cx) => { this.panelHeight = size.height; })
      .bg(t.background).text_color(t.foreground).text_size(13)
      .on_hover((on, cx) => { if (!on && this.drag) { this.drag = null; cx.notify(); } })
      .on_mouse_up("left", (_e, cx) => { if (this.drag) { this.drag = null; cx.notify(); } })
      .on_key_down((e, cx) => {
        inUse = this;
        if (e.key === "escape" && this.escape(cx)) cx.stop_propagation();
      })
      // Dragging a window moves it. Only its header may: in here a drag moves a note or selects.
      .on_mouse_down("left", (_e, cx) => {
        inUse = this;
        if (this.overlay && !this.onHeader) cx.stop_propagation();
        this.onHeader = false;
      })
      .child(!this.dir
        ? v_flex().flex_1().min_h(0).child(this.header(t, div().flex_1().font_semibold().child("Notes"))).child(this.setup(t))
        : this.code ? this.noteView(t) : this.preview ? this.previewView(t) : this.listView(t));
  }
}
