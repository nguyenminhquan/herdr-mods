// The Processes tab: what each running Claude has started, and what was left behind when
// whatever started it ended. This computer only.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, panes, terminals, theme, run, openOverlay, window, checking } from "herdr";
import { build, chosen, label, hideKey, formatAge, formatMem, formatCpu } from "../processes/model.js";
import { readAll, readDetails } from "../processes/scan.js";
import { TEXT, SIZE, Badge, Icon, GroupHeader } from "./ui.js";

const TICK = 3000;
// Behind another tab only the count shows: look every fifth tick.
const SLOW = 5;
// From here a row's CPU stands out.
const BUSY = 50;

const base = (path) => path?.split("/").filter(Boolean).pop() ?? "";
const clip = (text, max) => (text.length > max ? `${text.slice(0, max)}…` : text);
const flat = (nodes) => nodes.flatMap((n) => [n, ...flat(n.children)]);

export class Processes {
  init(_props, cx) {
    this.active = false;
    this.ticks = 0;
    this.found = null;
    this.error = null;
    this.ports = new Map();
    this.folders = new Map();
    this.known = JSON.parse(localStorage.getItem("processes.known") ?? "{}");
    this.hidden = JSON.parse(localStorage.getItem("processes.hidden") ?? "[]");
    // Groups start open but for Hidden; trees start closed.
    this.folded = new Set(["hidden"]);
    this.open = new Set();
    this.picked = new Set();
    if (checking()) return;
    cx.timer.every(TICK, (cx) => {
      this.ticks += 1;
      if (window()?.visible && (this.active || this.ticks % SLOW === 0)) this.refresh(cx);
    });
    this.refresh(cx);
  }

  setActive(active, cx) {
    this.active = active;
    if (active) this.refresh(cx);
  }

  refresh(cx) {
    if (this.busy) return;
    this.busy = true;
    cx.spawn(async (cx) => {
      const before = this.count();
      const failed = this.error;
      try {
        const { rows, tags } = await readAll();
        const found = build({ rows, tags, known: this.known });
        if (this.active) {
          const mine = [...found.left, ...found.sessions.flatMap((s) => s.roots)];
          const pids = [...flat(mine).map((n) => n.pid), ...found.sessions.map((s) => s.pid)];
          ({ ports: this.ports, folders: this.folders } = await readDetails(pids));
        }
        this.found = found;
        this.prunePicked();
        this.remember(found.known);
        this.error = null;
      } catch (e) {
        this.error = e.message;
      } finally {
        this.busy = false;
      }
      if (this.active || before !== this.count() || failed !== this.error) cx.notify();
    });
  }

  remember(known) {
    const text = JSON.stringify(known);
    if (text !== JSON.stringify(this.known)) localStorage.setItem("processes.known", text);
    this.known = known;
  }

  isHidden(node) {
    return this.hidden.includes(hideKey(node.command));
  }

  setHidden(node, hide, cx) {
    const key = hideKey(node.command);
    this.hidden = [...this.hidden.filter((k) => k !== key), ...(hide ? [key] : [])];
    localStorage.setItem("processes.hidden", JSON.stringify(this.hidden));
    // The row moves away from under the pointer, and no hover-out comes.
    this.hovered = null;
    cx.notify();
  }

  all() {
    return this.found ? [...this.found.left, ...this.found.sessions.flatMap((s) => s.roots)] : [];
  }

  // Ended processes lose their tick.
  prunePicked() {
    const ids = new Set(flat(this.all()).map((n) => n.id));
    for (const id of this.picked) if (!ids.has(id)) this.picked.delete(id);
  }

  pickAll(nodes, on, cx) {
    for (const n of nodes) {
      if (on) this.picked.add(n.id);
      else this.picked.delete(n.id);
    }
    cx.notify();
  }

  // Null until the first look.
  count() {
    return this.found && this.all().filter((n) => !this.isHidden(n)).length;
  }

  toggle(set, id, cx) {
    if (!set.delete(id)) set.add(id);
    cx.notify();
  }

  // ── Drawing ───────────────────────────────────────────────────────────────

  render() {
    const t = theme();
    const list = v_flex()
      .id("pr-list")
      .flex_1()
      .min_h(0)
      .px(8)
      .overflow_y_scrollbar()
      .mode("always")
      .when(Boolean(this.error), (el) => el.child(this.message(`Couldn't list processes: ${this.error}`, t.blocked)))
      .children(this.found ? this.groups(t) : this.error ? [] : [this.message("Looking…", t.dim)]);
    return v_flex()
      .flex_1()
      .min_h(0)
      .child(list)
      .when(this.picked.size > 0, (el) => el.child(this.pickedBar(t)));
  }

  // What to do with the ticked rows, under the list.
  pickedBar(t) {
    const nodes = chosen(this.all(), this.picked);
    const total = nodes.reduce((sum, n) => sum + n.total.count, 0);
    const button = (id, text, onClick) =>
      h_flex()
        .id(id)
        .flex_none()
        .h(24)
        .px(10)
        .items_center()
        .rounded(6)
        .cursor_pointer()
        .text_size(TEXT.label)
        .font_medium()
        .on_click(onClick)
        .child(text);
    return h_flex()
      .flex_none()
      .h(40)
      .px(12)
      .gap(6)
      .items_center()
      .border_t(1)
      .border_color(t.border)
      .child(
        div()
          .flex_1()
          .min_w(0)
          .truncate()
          .text_size(TEXT.small)
          .text_color(t.muted)
          .child(`${this.picked.size} selected`),
      )
      .child(
        button("pr-clear", "Clear", (_e, cx) => {
          this.picked.clear();
          cx.notify();
        })
          .text_color(t.muted)
          .hover((s) => s.bg(t.hover).text_color(t.foreground)),
      )
      .child(
        button("pr-kill-picked", total > 1 ? `Kill ${total} processes…` : "Kill…", () => this.askKill(nodes))
          .bg(t.blocked + "26")
          .text_color(t.blocked)
          .hover((s) => s.opacity(0.88)),
      );
  }

  tick(node, t) {
    const on = this.picked.has(node.id);
    return div()
      .id(`pr-tick-${node.id}`)
      .size(13)
      .flex_none()
      .flex()
      .items_center()
      .justify_center()
      .rounded(3)
      .border_1()
      .border_color(on ? t.accent : t.input)
      .cursor_pointer()
      .accessibility_label(on ? "Deselect" : "Select")
      .when(on, (el) => el.bg(t.accent).text_color(t.accent_foreground).child(Icon("check", 10)))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        this.toggle(this.picked, node.id, cx);
      });
  }

  // On a group's header, while pointed at or once something is ticked.
  selectAll(id, nodes, t) {
    if (this.over !== id && !this.picked.size) return null;
    const every = nodes.every((n) => this.picked.has(n.id));
    return div()
      .id(`pr-all-${id}`)
      .flex_none()
      .px(5)
      .py(1)
      .rounded(4)
      .text_color(t.dim)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        this.pickAll(nodes, !every, cx);
      })
      .child(every ? "Select none" : "Select all");
  }

  overHeader(id) {
    return (on, cx) => {
      if (on) this.over = id;
      else if (this.over === id) this.over = null;
      cx.notify();
    };
  }

  message(text, color) {
    return div().px(8).py(6).text_size(TEXT.small).text_color(color).child(text);
  }

  groups(t) {
    const shown = (nodes) => nodes.filter((n) => !this.isHidden(n));
    const { left, sessions } = this.found;
    const hidden = this.all().filter((n) => this.isHidden(n));
    const groups = [];
    const add = (id, header, rows) => {
      const folded = this.folded.has(id);
      groups.push([header(folded, groups.length > 0), ...(folded ? [] : rows())]);
    };
    const section = (id, name, nodes, color, opts) =>
      add(
        id,
        (folded, divided) =>
          GroupHeader({
            id: `pr-${id}`,
            label: name,
            count: nodes.length,
            labelColor: color,
            folded,
            divided,
            action: this.selectAll(id, nodes, t),
            onClick: (cx) => this.toggle(this.folded, id, cx),
          }).on_hover(this.overHeader(id)),
        () => nodes.flatMap((n) => this.rows(n, 0, opts, t)),
      );

    const leftShown = shown(left);
    if (leftShown.length) section("left", "Left behind", leftShown, t.blocked, { from: true });
    for (const s of sessions) {
      const nodes = shown(s.roots);
      if (!nodes.length) continue;
      add(
        s.id,
        (folded, divided) => this.sessionHeader(s, nodes, folded, divided, t),
        () => nodes.flatMap((n) => this.rows(n, 0, {}, t)),
      );
    }
    if (!groups.length) groups.push([this.message("Nothing started by Claude is running.", t.dim)]);
    if (hidden.length) section("hidden", "Hidden", hidden, t.dim, { from: true, hidden: true });
    return groups.flat();
  }

  // A session is called what the Agents tab calls it; outside Herdr, by its folder.
  sessionName(s) {
    const agent = agents().find((a) => a.address === s.terminal);
    if (!agent) return { name: base(this.folders.get(s.pid)) || `Claude ${s.pid}`, place: "outside Herdr" };
    const named = agent.tab_name && !/^\d+$/.test(agent.tab_name);
    return {
      name: (named ? agent.tab_name : agent.title) || agent.tab_name,
      place: s.background ? "background" : agent.space_name,
    };
  }

  // The chevron folds it; the rest goes to its terminal.
  sessionHeader(s, nodes, folded, divided, t) {
    const all = this.selectAll(s.id, nodes, t);
    const { name, place } = this.sessionName(s);
    const go = this.goTo(s.terminal);
    const fold = (_e, cx) => {
      cx.stop_propagation();
      this.toggle(this.folded, s.id, cx);
    };
    return h_flex()
      .id(`pr-s-${s.id}`)
      .h(SIZE.group)
      .flex_none()
      .px(8)
      .gap(6)
      .items_center()
      .text_size(TEXT.caption)
      .text_color(t.muted)
      .cursor_pointer()
      .when(divided, (el) => el.mt(4).border_t(1).border_color(t.border))
      .hover((st) => st.text_color(t.foreground))
      .on_hover(this.overHeader(s.id))
      .on_click((e, cx) => (go ? go() : fold(e, cx)))
      .child(
        div()
          .id(`pr-fold-${s.id}`)
          .p(2)
          .rounded(4)
          .hover((st) => st.bg(t.hover))
          .on_click(fold)
          .child(Icon(folded ? "chevron-right" : "chevron-down", 12).text_color(t.dim)),
      )
      .child(
        div()
          .id(`pr-name-${s.id}`)
          .min_w(0)
          .truncate()
          .font_medium()
          .tooltip(go ? `Go to ${name}` : `${name}, pid ${s.pid}`)
          .child(name),
      )
      .child(Badge(nodes.length))
      .child(div().flex_1().min_w(0).truncate().text_right().text_color(t.dim).child(all ? "" : (place ?? "")))
      .when(Boolean(all), (el) => el.child(all));
  }

  // Shows a terminal: its pane, or a peek at one without. Null when it's gone.
  goTo(terminal) {
    if (!terminal) return null;
    if (panes().some((p) => p.terminal === terminal)) return () => run("pane.focus", { terminal });
    const live = terminals().some((k) => k.address === terminal && k.state === "live");
    return live ? () => run("terminal.peek", { terminal }) : null;
  }

  rows(node, depth, opts, t) {
    const open = this.open.has(node.id);
    return [
      this.row(node, depth, open, opts, t),
      ...(open ? node.children.flatMap((c) => this.rows(c, depth + 1, opts, t)) : []),
    ];
  }

  row(node, depth, open, opts, t) {
    const hovered = this.hovered === node.id;
    const nested = node.children.length > 0;
    const picking = this.picked.size > 0;
    // A row with others under it opens; while picking, any other gets its tick.
    const press = nested ? this.open : picking ? this.picked : null;
    // Closed, a row speaks for everything under it.
    const use = open ? node : node.total;
    const ports = open ? (this.ports.get(node.pid) ?? []) : this.portsUnder(node);
    const from = opts.from && depth === 0 ? base(this.folders.get(node.pid)) : "";
    const quiet = (text) => div().flex_none().text_size(TEXT.caption).text_color(t.dim).child(text);
    // Numbers line up from row to row.
    const column = (text, width) => quiet(text).w(width).whitespace_nowrap().text_right();
    return h_flex()
      .id(`pr-${node.id}`)
      .pl(8 + depth * 14)
      .pr(8)
      .h(SIZE.row)
      .flex_none()
      .rounded(8)
      .items_center()
      .gap(6)
      .hover((s) => s.bg(t.hover))
      .on_hover((on, cx) => {
        if (on) this.hovered = node.id;
        else if (this.hovered === node.id) this.hovered = null;
        cx.notify();
      })
      .when(this.picked.has(node.id), (el) => el.bg(t.selected))
      .when(Boolean(press), (el) => el.cursor_pointer().on_click((_e, cx) => this.toggle(press, node.id, cx)))
      .child(
        hovered || picking
          ? this.tick(node, t)
          : h_flex()
              .w(13)
              .flex_none()
              .justify_center()
              .when(nested, (el) => el.child(Icon(open ? "chevron-down" : "chevron-right", 11).text_color(t.dim))),
      )
      .child(
        div()
          .id(`pr-cmd-${node.id}`)
          .flex_1()
          .min_w(0)
          .truncate()
          .text_size(TEXT.small)
          .text_color(t.foreground)
          .tooltip(this.about(node))
          .child(clip(label(node.command), 200)),
      )
      .when(Boolean(from) && from !== "/", (el) =>
        el.child(quiet(from).max_w(110).truncate()),
      )
      .children(
        ports.slice(0, 2).map((p) =>
          div().flex_none().text_size(TEXT.caption).text_color(t.accent).child(`:${p}`),
        ),
      )
      .when(ports.length > 2, (el) => el.child(quiet(`+${ports.length - 2}`)))
      .child(column(formatCpu(use.cpu), 34).when(use.cpu >= BUSY, (el) => el.text_color(t.working)))
      .when(!hovered, (el) => el.child(column(formatMem(use.rss), 46)).child(column(formatAge(node.age), 24)))
      .when(hovered && depth === 0, (el) =>
        el.child(
          opts.hidden
            ? this.action(node, "eye", "Show again", t.foreground, (cx) => this.setHidden(node, false, cx), t)
            : this.action(node, "eye-off", `Hide ${hideKey(node.command)}`, t.foreground, (cx) => this.setHidden(node, true, cx), t),
        ),
      )
      .when(hovered, (el) => el.child(this.action(node, "x", "Kill…", t.blocked, () => this.askKill([node]), t)));
  }

  action(node, icon, tip, color, onClick, t) {
    return div()
      .id(`pr-${icon}-${node.id}`)
      .flex_none()
      .p(3)
      .rounded(4)
      .text_color(t.dim)
      .cursor_pointer()
      .accessibility_label(tip)
      .tooltip(clip(tip, 80))
      .hover((s) => s.bg(t.selected).text_color(color))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        onClick(cx);
      })
      .child(Icon(icon, 13));
  }

  portsUnder(node) {
    return [...new Set(flat([node]).flatMap((n) => this.ports.get(n.pid) ?? []))].sort((a, b) => a - b);
  }

  about(node) {
    const folder = this.folders.get(node.pid);
    const more = node.total.count - 1;
    return [
      clip(label(node.command), 400),
      `pid ${node.pid}${more ? `, ${more} more under it` : ""}`,
      ...(folder ? [folder] : []),
    ].join("\n");
  }

  askKill(nodes) {
    openOverlay({
      mod: "better-sidebar",
      kind: "dialog",
      width: 440,
      height: nodes.length > 1 ? 340 : 230,
      props: {
        view: "kill-process",
        items: nodes.map((node) => ({
          pid: node.pid,
          start: node.start,
          name: clip(label(node.command), nodes.length > 1 ? 120 : 300),
          folder: this.folders.get(node.pid) ?? null,
          count: node.total.count,
        })),
      },
    });
  }
}
