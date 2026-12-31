// Claude history: every Claude Code session on this computer, grouped by git repo, to pick
// one up again. Opened from the command palette ("Claude history").
//
// Home: search, the 5 newest sessions, then a grid of repos (worktrees and subfolders count
// as their repo; deleted folders go in "Folder gone", last). A repo: its sessions, newest
// first. Each session shows its first and last message.
// Typing searches every session (title, first and last messages, folder, branch, repo).
// Sessions a program started (`claude -p`, the SDK) are left out until Background is on.
//
// Enter on a session:
//   running in Herdr      -> jump to its tab
//   running elsewhere     -> nothing (a second copy would write the same conversation)
//   folder gone           -> nothing (claude --resume needs the original folder)
//   otherwise             -> `claude --resume <id>` in a new tab of the space that has a pane in
//                            that exact folder, or in a new space there when none does.
// Esc: clears the search, then goes back, then closes. Data comes from ./scan.py.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { exec, appHome, home, checking, agents, panes, spaces, run, theme, props, closeOverlay, notify, window } from "herdr";

const ICON = (name) => `mods/claude-history/icons/${name}.svg`;
const COLS = 4;
const RECENT = 5;
const GONE = "__gone__";
const LIVE_POLL_MS = 4000;
const LIST_HEIGHT = 520;
const BACKGROUND = "background";
const URGENCY = { blocked: 4, done: 3, working: 2, idle: 1 };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function ago(ms) {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 14) return `${Math.floor(s / 86400)}d ago`;
  if (s < 86400 * 60) return `${Math.floor(s / 604800)}w ago`;
  const d = new Date(ms);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}${d.getFullYear() === new Date().getFullYear() ? "" : ` ${d.getFullYear()}`}`;
}

const trim = (p) => (p && p.length > 1 ? p.replace(/\/+$/, "") : p);
const base = (p) => trim(p).split("/").pop() || p;
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

export default class ClaudeHistory extends View {
  init(_props, cx) {
    this.data = null; // { sessions, home } from scan.py
    this.live = []; // running Claude Code processes
    this.error = null;
    this.page = null; // a repo key, or null for home
    this.query = "";
    this.background = localStorage.getItem(BACKGROUND) === "true";
    this.sel = 0;
    this.nav = { count: 0, gridStart: null, itemChild: [] };
    this.inputFocused = true;
    this.scroll = ScrollHandle.new();
    this.handle = cx.focus_handle();
    this.input = InputState.new({ placeholder: "Search every session: title, message, folder, branch…" });
    this.input.on("change", (_e, cx) => {
      this.query = this.input.value();
      this.sel = 0;
      this.scroll.scroll_to_item(0);
      cx.notify();
    });
    this.input.on("submit", (_e, cx) => this.activate(cx));
    this.input.on("focus", () => (this.inputFocused = true));
    this.input.on("blur", () => (this.inputFocused = false));
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());

    if (checking()) {
      this.data = { sessions: [], home: home() };
      return;
    }
    cx.spawn(async (cx) => this.load(cx));
    cx.timer.every(LIVE_POLL_MS, (cx) => {
      if (window()?.visible === false) return;
      cx.spawn(async (cx) => this.loadLive(cx));
    });
  }

  script() {
    return `${appHome()}/mods/claude-history/scan.py`;
  }

  async load(cx) {
    try {
      const r = await exec("python3", ["-I", this.script()], { timeout: 120000 });
      if (r.code !== 0) throw new Error(r.stderr.trim().split("\n").pop() || `scan.py exited with ${r.code}`);
      const d = JSON.parse(r.stdout);
      for (const s of d.sessions) {
        s.hay = [s.title, s.first, s.prompt, s.last?.text, s.cwd, s.branch, s.repoName].filter(Boolean).join(" ").toLowerCase();
      }
      this.data = d;
      this.live = d.live ?? [];
    } catch (e) {
      this.error = String(e?.message ?? e);
    }
    cx.notify();
  }

  async loadLive(cx) {
    try {
      const r = await exec("python3", ["-I", this.script(), "live"], { timeout: 15000 });
      if (r.code !== 0) return;
      const live = JSON.parse(r.stdout).live ?? [];
      if (JSON.stringify(live) === JSON.stringify(this.live)) return;
      this.live = live;
      cx.notify();
    } catch {}
  }

  close() {
    closeOverlay(props().overlay);
  }

  tilde(p) {
    const h = this.data?.home ?? home();
    return p === h ? "~" : p?.startsWith(h + "/") ? "~" + p.slice(h.length) : p;
  }

  // Where in its repo a session ran: a worktree's folder (without the repo name it repeats)
  // or a subfolder. Null when it ran at the repo's root.
  where(s) {
    if (s.gone) return this.tilde(s.cwd);
    if (!s.repo || trim(s.cwd) === trim(s.repo)) return null;
    if (s.cwd.startsWith(trim(s.repo) + "/")) return s.cwd.slice(trim(s.repo).length + 1);
    const b = base(s.cwd);
    return b.startsWith(s.repoName + "-") ? b.slice(s.repoName.length + 1) : b;
  }

  // Sessions with their state, grouped by repo. Recomputed per render: agents, panes and the
  // live list all move, and 300 sessions are cheap.
  model() {
    const all = this.data?.sessions ?? [];
    const hidden = this.background ? [] : all.filter((s) => s.background);
    const sessions = this.background ? all : all.filter((s) => !s.background);
    const byId = new Map(sessions.map((s) => [s.id, s]));
    const cwdOfPane = new Map(panes().map((p) => [p.pane, trim(p.cwd)]));
    const claude = agents().filter((a) => a.app === "claude-code" || a.program?.key === "claude");
    const taken = new Set();
    const agentOf = new Map();
    const norm = (x) => (x ?? "").toLowerCase();
    // Herdr terminals don't carry a pid: match a running session to a Claude terminal in the
    // same folder, preferring one whose tab or title shows the session's title.
    const live = this.live.filter((l) => byId.has(l.id));
    for (const pass of ["title", "folder"]) {
      for (const l of live) {
        // A background session has no terminal: it must not take another's in its folder.
        if (agentOf.has(l.id) || byId.get(l.id).background) continue;
        const title = norm(byId.get(l.id).title);
        const hit = claude.find(
          (a) =>
            !taken.has(a.address) &&
            cwdOfPane.get(a.pane) === trim(l.cwd) &&
            (pass === "folder" || (title && (norm(a.tab_name) + " " + norm(a.title)).includes(title))),
        );
        if (hit) {
          agentOf.set(l.id, hit);
          taken.add(hit.address);
        }
      }
    }
    const liveIds = new Set(live.map((l) => l.id));
    for (const s of sessions) {
      s.agent = agentOf.get(s.id) ?? null;
      s.state = s.agent ? "here" : liveIds.has(s.id) ? "elsewhere" : s.gone ? "gone" : "idle";
    }

    const groups = new Map();
    for (const s of sessions) {
      const key = s.gone ? GONE : s.repo;
      let g = groups.get(key);
      if (!g) {
        g = s.gone
          ? { key, name: "Folder gone", path: "deleted folders", gone: true, sessions: [], latest: s.mtime, status: null }
          : { key, name: s.repoName, path: this.tilde(s.repo), gone: false, sessions: [], latest: s.mtime, status: null };
        groups.set(key, g);
      }
      g.sessions.push(s);
      g.latest = Math.max(g.latest, s.mtime);
      if (s.agent && (URGENCY[s.agent.status] ?? 0) > (URGENCY[g.status] ?? 0)) g.status = s.agent.status;
      if (s.state === "elsewhere" && !g.status) g.elsewhere = true;
    }
    const ordered = [...groups.values()].sort((a, b) => (a.gone - b.gone) || b.latest - a.latest);
    return { sessions, hidden, any: all.some((s) => s.background), groups: ordered, byKey: groups };
  }

  toggleBackground(cx) {
    this.background = !this.background;
    localStorage.setItem(BACKGROUND, String(this.background));
    // The open repo may have had only background sessions.
    if (this.page && !this.model().byKey.has(this.page)) this.page = null;
    this.sel = 0;
    this.scroll.scroll_to_item(0);
    this.input.focus();
    cx.notify();
  }

  matches(s) {
    const words = this.query.toLowerCase().split(/\s+/).filter(Boolean);
    return words.every((w) => s.hay.includes(w));
  }

  // The space to resume in: one with a pane in exactly that folder (the shown one first).
  spaceFor(cwd) {
    const spaceOfTab = new Map();
    for (const sp of spaces()) if (!sp.machine) for (const t of sp.tabs) spaceOfTab.set(t.id, sp);
    const hits = panes()
      .filter((p) => p.cwd && trim(p.cwd) === trim(cwd))
      .map((p) => spaceOfTab.get(p.tab))
      .filter(Boolean);
    return hits.find((sp) => sp.active) ?? hits[0] ?? null;
  }

  activate(cx) {
    const item = this.nav.items?.[this.sel];
    if (!item) return;
    if (item.kind === "repo") {
      this.page = item.g.key;
      this.sel = 0;
      this.scroll.scroll_to_item(0);
      this.input.focus();
      cx?.notify();
      return;
    }
    this.open(item.s);
  }

  open(s) {
    if (s.state === "gone") {
      notify({ title: "Folder is gone", body: `${this.tilde(s.cwd)} no longer exists, so this session can't resume there.`, level: "warning" });
      return;
    }
    if (s.state === "elsewhere") {
      notify({ title: "Running outside Herdr", body: "This session is open in another terminal. Resuming it here would run two copies of one conversation.", level: "info" });
      return;
    }
    this.close();
    if (s.agent) {
      run("tab.select", { id: s.agent.tab });
      run("agent.focus", { terminal: s.agent.address });
      return;
    }
    const argv = ["claude", "--resume", s.id];
    const space = this.spaceFor(s.cwd);
    if (space) run("tab.new", { space: space.id, folder: s.cwd, argv });
    else run("space.new", { folder: s.cwd, argv });
  }

  back(cx) {
    this.page = null;
    this.sel = 0;
    this.scroll.scroll_to_item(0);
    cx.notify();
  }

  // Arrow keys. The home grid moves in two dimensions; lists move up and down.
  move(key) {
    const { count, gridStart: g } = this.nav;
    if (!count) return false;
    let i = this.sel;
    const inGrid = g !== null && i >= g;
    const rowOf = (n) => Math.floor((n - g) / COLS);
    if (key === "down") {
      if (!inGrid) i = Math.min(i + 1, count - 1);
      else if (i + COLS < count) i += COLS;
      else if (rowOf(i) < rowOf(count - 1)) i = count - 1;
    } else if (key === "up") {
      if (!inGrid) i = Math.max(0, i - 1);
      else if (i - COLS >= g) i -= COLS;
      else if (g > 0) i = g - 1;
    } else if (key === "left" || key === "right") {
      if (!inGrid) return false;
      i = Math.max(g, Math.min(count - 1, i + (key === "left" ? -1 : 1)));
    } else return false;
    this.sel = i;
    const child = this.nav.itemChild[i];
    this.scroll.scroll_to_item(i === 0 ? 0 : child);
    return true;
  }

  onKey(e, cx) {
    const k = e.key;
    if (k === "escape") {
      if (this.query) {
        this.input.set_value("");
        this.query = "";
        this.sel = 0;
      } else if (this.page) this.back(cx);
      else return this.close();
      cx.stop_propagation();
      cx.notify();
      return;
    }
    if (k === "backspace" && !this.query && this.page) {
      this.back(cx);
      cx.stop_propagation();
      return;
    }
    if (k === "enter" && !this.inputFocused) {
      this.activate(cx);
      cx.stop_propagation();
      return;
    }
    if (this.move(k)) {
      cx.stop_propagation();
      cx.notify();
    }
  }

  // ── drawing ────────────────────────────────────────────────────────────

  glyph(t, s) {
    const st = s.agent?.status;
    if (st === "working") return svg(ICON("spinner")).size(11).flex_none().text_color(t.working).spin(900);
    if (st) return div().w(11).flex_none().text_size(10).text_color(t[st] ?? t.idle).child("●");
    if (s.state === "elsewhere") return div().w(11).flex_none().text_size(10).text_color(t.muted).child("◐");
    return div().w(11).flex_none().text_size(10).text_color(t.dim).child("○");
  }

  sessionRow(t, s, idx, showRepo) {
    const on = idx === this.sel;
    const muted = s.state === "gone" || s.state === "elsewhere";
    const where = this.where(s);
    const label = { here: s.agent?.status === "blocked" ? "needs you" : "open", elsewhere: "running elsewhere", gone: "folder gone" }[s.state] ?? (s.background ? "background" : undefined);
    const meta = h_flex()
      .flex_none()
      .gap(8)
      .items_center()
      .text_size(11)
      .text_color(t.dim)
      .when(showRepo && !s.gone, (el) => el.child(div().max_w(160).truncate().text_color(t.muted).child(s.repoName)))
      .when(Boolean(s.branch), (el) =>
        el.child(
          h_flex()
            .gap(3)
            .items_center()
            .max_w(200)
            .child(svg(ICON("git-branch")).size(11).flex_none())
            .child(div().truncate().child(s.branch)),
        ),
      )
      .when(Boolean(where), (el) => el.child(div().max_w(200).truncate().child(where)))
      .when(Boolean(label), (el) =>
        el.child(div().text_color(s.state === "here" ? t[s.agent?.status] ?? t.accent : t.muted).child(label)),
      )
      .child(div().w(52).flex_none().text_right().child(ago(s.mtime)));
    return v_flex()
      .id(`ch-s-${s.id}`)
      .px(10)
      .py(6)
      .gap(2)
      .rounded(7)
      .cursor_pointer()
      .when(on, (el) => el.bg(t.hover))
      .hover((st) => st.bg(t.hover))
      .on_click((_e, cx) => {
        this.sel = idx;
        this.activate(cx);
      })
      .child(
        h_flex()
          .gap(9)
          .items_center()
          .child(this.glyph(t, s))
          .child(div().flex_1().min_w(0).truncate().text_color(muted ? t.dim : t.foreground).child(s.title))
          .child(meta),
      )
      .children(this.ends(s).map(([label, text]) =>
        h_flex()
          .pl(20)
          .gap(6)
          .text_size(11.5)
          .text_color(t.dim)
          .child(div().w(30).flex_none().text_color(t.muted).child(label))
          .child(div().flex_1().min_w(0).truncate().child(text)),
      ));
  }

  // The first and last message, without repeating the title or each other.
  ends(s) {
    const last = s.last?.text;
    return [
      ...(s.first && s.first !== s.title ? [["First", s.first]] : []),
      ...(last && last !== s.first && last !== s.title ? [["Last", `${s.last.by === "claude" ? "Claude" : "You"}: ${last}`]] : []),
    ];
  }

  card(t, g, idx) {
    const on = idx === this.sel;
    const dot = g.status
      ? g.status === "working"
        ? svg(ICON("spinner")).size(10).flex_none().text_color(t.working).spin(900)
        : div().flex_none().text_size(9).text_color(t[g.status] ?? t.idle).child("●")
      : g.elsewhere
        ? div().flex_none().text_size(9).text_color(t.muted).child("◐")
        : null;
    return v_flex()
      .id(`ch-g-${idx}`)
      .flex_1()
      .min_w(0)
      .h(84)
      .px(12)
      .py(10)
      .gap(3)
      .rounded(9)
      .border_1()
      .border_color(on ? t.accent : t.border)
      .bg(on ? t.hover : t.background)
      .cursor_pointer()
      .hover((st) => st.bg(t.hover))
      .on_click((_e, cx) => {
        this.sel = idx;
        this.activate(cx);
      })
      .child(
        h_flex()
          .gap(6)
          .items_center()
          .child(svg(ICON(g.gone ? "archive" : "folder")).size(13).flex_none().text_color(t.dim))
          .child(div().flex_1().min_w(0).truncate().font_semibold().text_color(g.gone ? t.dim : t.foreground).child(g.name))
          .when(Boolean(dot), (el) => el.child(dot)),
      )
      .child(div().truncate().text_ellipsis_start().text_size(11).text_color(t.dim).child(g.path))
      .child(div().truncate().text_size(11).text_color(t.muted).child(`${plural(g.sessions.length, "session")} · ${ago(g.latest)}`));
  }

  section(t, text) {
    return div().px(4).pt(10).pb(4).text_size(11).font_semibold().text_color(t.dim).child(text);
  }

  groupHead(t, g, n) {
    return h_flex()
      .px(6)
      .pt(12)
      .pb(3)
      .gap(7)
      .items_center()
      .text_size(11.5)
      .child(svg(ICON(g.gone ? "archive" : "folder")).size(12).flex_none().text_color(t.dim))
      .child(div().font_semibold().text_color(g.gone ? t.dim : t.foreground).child(g.name))
      .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(g.path))
      .child(div().flex_none().text_color(t.dim).child(plural(n, "match").replace("matchs", "matches")));
  }

  // The scroll area's children, and which child each selectable item lives in.
  body(t, m) {
    const children = [];
    const items = [];
    const itemChild = [];
    let gridStart = null;
    const addRow = (s, showRepo) => {
      itemChild.push(children.length);
      children.push(this.sessionRow(t, s, items.length, showRepo));
      items.push({ kind: "session", s });
    };
    const g = this.page ? m.byKey.get(this.page) : null;

    if (this.query) {
      const pool = g ? [g] : m.groups;
      for (const group of pool) {
        const hits = group.sessions.filter((s) => this.matches(s));
        if (!hits.length) continue;
        if (!g) children.push(this.groupHead(t, group, hits.length));
        for (const s of hits) addRow(s, false);
      }
      if (!items.length) {
        const more = m.hidden.filter((s) => (!g || (s.gone ? GONE : s.repo) === g.key) && this.matches(s)).length;
        children.push(this.empty(t, `No session matches “${this.query}”.${more ? ` ${plural(more, "background session")} would: turn on Background.` : ""}`));
      }
    } else if (g) {
      for (const s of g.sessions) addRow(s, false);
    } else {
      const recent = m.sessions.slice(0, RECENT);
      if (recent.length) children.push(this.section(t, "RECENT"));
      for (const s of recent) addRow(s, true);
      if (m.groups.length) children.push(this.section(t, `REPOS · ${m.groups.length}`));
      gridStart = items.length;
      for (let i = 0; i < m.groups.length; i += COLS) {
        const row = h_flex().gap(8).pb(8);
        const cells = [];
        for (let j = i; j < Math.min(i + COLS, m.groups.length); j++) {
          itemChild.push(children.length);
          cells.push(this.card(t, m.groups[j], items.length));
          items.push({ kind: "repo", g: m.groups[j] });
        }
        // Fillers keep a short last row on the grid: same padding and border as a card,
        // or flex hands the real cards the difference and they come out wider.
        while (cells.length < COLS) cells.push(div().flex_1().min_w(0).px(12).border_1().border_color("#00000000"));
        children.push(row.children(cells));
      }
      if (!m.sessions.length) children.push(this.empty(t, "No Claude Code sessions found in ~/.claude/projects."));
    }
    this.nav = { count: items.length, gridStart, itemChild, items };
    this.sel = Math.max(0, Math.min(this.sel, items.length - 1));
    return children;
  }

  empty(t, text) {
    return div().p(24).text_color(t.dim).child(text);
  }

  header(t, m) {
    const g = this.page ? m.byKey.get(this.page) : null;
    const title = g
      ? h_flex()
          .flex_1()
          .min_w(0)
          .gap(8)
          .items_center()
          .child(
            h_flex()
              .id("ch-back")
              .size(24)
              .flex_none()
              .items_center()
              .justify_center()
              .rounded(6)
              .text_color(t.muted)
              .cursor_pointer()
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .tooltip("Back (Esc)")
              .on_click((_e, cx) => this.back(cx))
              .child(svg(ICON("chevron-left")).size(15)),
          )
          .child(div().flex_none().text_size(15).font_semibold().text_color(t.foreground).child(g.name))
          .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(`${g.path} · ${plural(g.sessions.length, "session")}`))
      : h_flex()
          .flex_1()
          .gap(8)
          .items_center()
          .child(div().text_size(15).font_semibold().text_color(t.foreground).child("Claude history"))
          .when(Boolean(this.data), (el) =>
            el.child(div().text_color(t.dim).child(`${plural(m.sessions.length, "session")} · ${m.groups.length} repos`)),
          );
    return h_flex()
      .flex_none()
      .items_center()
      .child(title)
      .child(
        div()
          .id("ch-esc")
          .px(6)
          .py(2)
          .rounded(5)
          .text_size(11)
          .text_color(t.dim)
          .cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click(() => this.close())
          .child("Esc"),
      );
  }

  backgroundSwitch(t) {
    const on = this.background;
    return h_flex()
      .id("ch-background")
      .flex_none()
      .h(24)
      .px(9)
      .gap(6)
      .items_center()
      .rounded(6)
      .border_1()
      .border_color(on ? t.input : t.border)
      .text_size(11.5)
      .cursor_pointer()
      .when(on, (el) => el.bg(t.selected).text_color(t.foreground))
      .when(!on, (el) => el.text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground)))
      .tooltip(on ? "Hide sessions started by programs" : "Show sessions started by programs")
      .on_click((_e, cx) => this.toggleBackground(cx))
      .child(div().size(6).flex_none().rounded_full().bg(on ? t.accent : t.input))
      .child("Background");
  }

  render() {
    const t = theme();
    const m = this.model();
    let content;
    if (this.error) {
      content = v_flex()
        .p(24)
        .gap(6)
        .child(div().text_color(t.blocked).child("Couldn't read Claude sessions"))
        .child(div().text_size(12).text_color(t.dim).child(this.error));
    } else if (!this.data) {
      content = h_flex()
        .p(24)
        .gap(10)
        .items_center()
        .text_color(t.dim)
        .child(svg(ICON("spinner")).size(14).text_color(t.accent).spin(900))
        .child("Reading Claude sessions…");
    } else {
      // A popup sizes to its content, so the list needs a height of its own (as picker's does).
      content = v_flex()
        .id("ch-list")
        .h(LIST_HEIGHT)
        .flex_none()
        .overflow_y_scrollbar()
        .track_scroll(this.scroll)
        .children(this.body(t, m));
    }

    return v_flex()
      .id("claude-history")
      .track_focus(this.handle)
      .size_full()
      .min_h(0)
      .p(18)
      .gap(10)
      .bg(t.popover)
      .text_size(13)
      .on_key_down((e, cx) => this.onKey(e, cx))
      .child(this.header(t, m))
      .child(
        h_flex()
          .h(36)
          .flex_none()
          .px(10)
          .gap(8)
          .items_center()
          .rounded(9)
          .border_1()
          .border_color(t.accent)
          .bg(t.background)
          .child(svg(ICON("search")).size(15).text_color(t.dim))
          .child(Input.new(this.input).flex_1().h_full().text_size(12.8).text_color(t.foreground))
          .when(m.any, (el) => el.child(this.backgroundSwitch(t))),
      )
      .child(content)
      .child(
        div()
          .flex_none()
          .text_size(11)
          .text_color(t.dim)
          .child(
            this.page
              ? "↑↓ move · ⏎ resume or jump to it · esc back"
              : "↑↓←→ move · ⏎ open · esc close · ○ resume · ● open in Herdr · ◐ running elsewhere",
          ),
      );
  }
}
