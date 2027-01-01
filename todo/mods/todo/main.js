// Todo: a simple checklist in the right panel, beside Notes, or a window (mod.open).
// Items live in shared state ("todo.items"), so every layout has the same ones and they
// persist in shared.json across restarts. Each has text, an optional link, and a group:
// Today, This week or Later. Drag an item to move it.
// Enter adds, and a pasted link becomes an item named from it (lib.js); click the box to
// toggle; double-click text to edit; hover for delete.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { appHome, checking, closeOverlay, exec, home, nextCommand, props, readTextFile, settings, setShared, shared, theme, window } from "herdr";
import { GROUPS, dropSpot, groupOf, inGroup, moveItem, nextGroup, normalizeUrl, parseEntry, siteColor, siteName, slackDeepLink, slackTeam, urlLabel } from "./lib.js";
import { keepBound } from "./bound-keys.js";

const KEY = "todo.items";
// How far the pointer moves, in px, before a press is a drag. Less is a click.
const DRAG_FROM = 4;
// A theme color thinned to a wash, to put behind text.
const wash = (color, alpha = "26") => color + alpha;
const colorOf = (t, group) => t[GROUPS.find((g) => g.id === group).color];
const icon = (name) => `mods/todo/${name}.svg`;
const items = () => shared(KEY) ?? [];
const save = (list) => setShared(KEY, list);
const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const mac = () => window()?.platform === "macos";
// Where Slack's desktop app keeps the workspaces signed in to.
const slackState = () => `${home()}/${mac() ? "Library/Application Support" : ".config"}/Slack/storage/root-state.json`;

export default class Todo extends View {
  init(_props, cx) {
    this.overlay = props()?.overlay ?? null;
    this.editing = null;
    this.hovered = null;
    // The item pressed on: { id, from }, and once it moves { at, spot }: the pointer in this
    // panel, and where the item would land.
    this.drag = null;
    this.boxes = new Map(); // where each group and item was last drawn
    this.group = GROUPS.some((g) => g.id === localStorage.getItem("group")) ? localStorage.getItem("group") : "today";
    this.input = InputState.new({ placeholder: "Add a todo, or paste a link" });
    this.input.on("submit", (_e, cx) => this.add(cx));
    this.input.on("change", (_e, cx) => cx.notify());
    this.editInput = InputState.new({ placeholder: "Todo" });
    this.editUrl = InputState.new({ placeholder: "Link (optional)" });
    const commit = (_e, cx) => this.commitEdit(cx);
    this.editInput.on("submit", commit);
    this.editUrl.on("submit", commit);
    if (this.overlay) this.openWindow(cx);
  }

  // Ready to type or paste into, and Esc closes it from anywhere inside.
  openWindow(cx) {
    this.handle = cx.focus_handle();
    const bind = (cx) => cx.bind_keys([
      { keystroke: "escape", action: "todo.close", context: "TodoWindow" },
      { keystroke: "escape", action: "todo.close", context: "TodoWindow > Input" },
    ]);
    if (checking()) bind(cx);
    else cx.spawn(async (cx) => keepBound({ bind: () => bind(cx), read: () => readTextFile(`${appHome()}/keys.json`).catch(() => null), sleep: (ms) => cx.sleep(ms) }));
    cx.spawn(async (cx) => {
      for (;;) {
        if (String(await nextCommand()).split(".").pop() !== "close") continue;
        if (this.drag) { this.drag = null; cx.notify(); }
        else if (this.editing) { this.editing = null; this.input.focus(); cx.notify(); }
        else closeOverlay(this.overlay);
      }
    });
    this.input.focus();
    // Herdr gives a new window the keyboard a moment after this runs.
    cx.timer.after(150, () => { if (!this.editing) this.input.focus(); });
  }

  add(cx) {
    const made = parseEntry(this.input.value());
    if (made.length) {
      save([...items(), ...made.map((i) => ({ id: newId(), ...i, done: false, group: this.group }))]);
      this.input.set_value("");
    }
    this.input.focus();
    cx.notify();
  }

  // Which group Enter adds to.
  pick(group, cx) {
    this.group = group;
    localStorage.setItem("group", group);
    this.input.focus();
    cx.notify();
  }

  // Every pointer move in the window, with positions against this panel.
  dragTo(e, cx) {
    const d = this.drag;
    if (!d) return;
    // Released outside the window: that release is never reported.
    if (e.pressed_button !== "left") { this.drag = null; return cx.notify(); }
    const { x, y } = e.position;
    if (!d.at && Math.hypot(x - d.from.x, y - d.from.y) < DRAG_FROM) return;
    const at = e.local_position, { width, height } = e.bounds, out = 24;
    const inside = at.x > -out && at.x < width + out && at.y > -out && at.y < height + out;
    this.drag = { ...d, at: { ...at, width }, spot: inside ? dropSpot(items(), d.id, y, this.boxes) : null };
    cx.notify();
  }

  drop(cx) {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    if (d.spot) save(moveItem(items(), d.id, d.spot.group, d.spot.before));
    cx.notify();
  }

  // Remembers where something is drawn, for dropSpot.
  track(el, id) {
    return el.on_window_mouse_move((e) => { if (this.drag) this.boxes.set(id, { top: e.bounds.y, bottom: e.bounds.y + e.bounds.height }); });
  }

  // The line that says where the dragged item lands. Drawn over the list, so nothing shifts.
  line(t, edge) {
    const color = colorOf(t, this.drag.spot.group);
    return div().absolute().left(8).right(8).h(2).rounded(1).bg(color)
      .child(div().absolute().left(-4).top(-2).size(6).rounded(3).bg(color))
      .when(edge === "top", (el) => el.top(-1)).when(edge === "bottom", (el) => el.bottom(-1));
  }

  // The three groups side by side, the current one filled.
  groups(t, id, current, onPick) {
    return h_flex().gap(4).children(GROUPS.map((g) => {
      const on = g.id === current;
      return div().id(`${id}-${g.id}`).h(22).px(8).flex().flex_none().items_center().rounded(5).cursor_pointer().text_size(11.5)
        .when(on, (el) => el.bg(wash(t[g.color])).text_color(t[g.color]).font_medium())
        .when(!on, (el) => el.text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground)))
        .on_click((_e, cx) => onPick(g.id, cx)).child(g.name);
    }));
  }

  update(id, patch) { save(items().map((i) => (i.id === id ? { ...i, ...patch } : i))); }
  remove(id) { save(items().filter((i) => i.id !== id)); }
  // Web links open in the browser, and Slack's in its desktop app at the channel or
  // message when that can be worked out. Other kinds (mailto:, obsidian:) go to the system.
  open(url, cx) {
    if (!/^https?:/i.test(url)) return void exec(mac() ? "open" : "xdg-open", [url]).catch(() => {});
    if (siteName(url) !== "Slack") return cx.open_url(url);
    cx.spawn(async (cx) => {
      try {
        const deep = await slackDeepLink(url, async (domain) => slackTeam(await readTextFile(slackState()), domain));
        if (deep && (await exec(mac() ? "open" : "xdg-open", [deep])).code === 0) return;
        if (!deep && mac() && (await exec("open", ["-a", "Slack", url])).code === 0) return;
      } catch {}
      cx.open_url(url);
    });
  }

  startEdit(item, cx) {
    if (this.editing && this.editing !== item.id) this.commitEdit(cx);
    this.editing = item.id;
    this.editGroup = groupOf(item);
    this.editInput.set_value(item.text);
    this.editUrl.set_value(item.url ?? "");
    this.editInput.focus();
    cx.notify();
  }

  commitEdit(cx) {
    if (!this.editing) return;
    const url = normalizeUrl(this.editUrl.value());
    // A link typed into the text becomes the item's, unless it has one.
    const raw = this.editInput.value().trim(), read = url ? [] : parseEntry(raw);
    const typed = read.length === 1 ? read[0] : { text: raw, url };
    const text = typed.text || (url && urlLabel(url));
    if (text) this.update(this.editing, { text, url: typed.url, group: this.editGroup });
    else this.remove(this.editing);
    this.editing = null;
    cx.notify();
  }

  field(state, t, focused) {
    return Input.new(state).h(26).px(6).rounded(5).border_1()
      .border_color(focused ? t.accent : t.input).bg(t.background).text_size(12.5).text_color(t.foreground);
  }

  row(item, t) {
    const editing = this.editing === item.id, color = colorOf(t, groupOf(item));
    const tint = siteColor(item.url ?? "") && !item.done ? t[siteColor(item.url)] : null;
    const box = div().id(`box-${item.id}`).size(16).flex_none().rounded(4).border_1()
      .border_color(item.done ? color : wash(color, "99")).bg(item.done ? wash(color, "99") : t.background)
      .cursor_pointer().when(!item.done, (el) => el.hover((s) => s.bg(wash(color))))
      .flex().items_center().justify_center()
      .on_click((_e, cx) => { this.update(item.id, { done: !item.done }); cx.notify(); })
      .when(item.done, (el) => el.child(svg(icon("check")).size(11).text_color(t.background)));

    const body = editing
      ? v_flex().flex_1().min_w(0).gap(4).py(4)
          .child(this.field(this.editInput, t, true))
          .child(this.field(this.editUrl, t, false))
          .child(h_flex().gap(6).items_center()
            .child(this.groups(t, `in-${item.id}`, this.editGroup, (g, cx) => { this.editGroup = g; cx.notify(); }))
            .child(div().flex_1())
            .child(div().id(`cancel-${item.id}`).px(8).h(22).flex().items_center().rounded(5).text_size(12)
              .text_color(t.muted).hover((s) => s.bg(t.hover))
              .on_click((_e, cx) => { this.editing = null; cx.notify(); }).child("Cancel"))
            .child(div().id(`save-${item.id}`).px(8).h(22).flex().items_center().rounded(5).text_size(12)
              .bg(t.solid).text_color(t.solid_foreground)
              .on_click((_e, cx) => this.commitEdit(cx)).child("Save")))
      : v_flex().flex_1().min_w(0).py(5)
          .child(div().id(`text-${item.id}`).text_size(12.5)
            .text_color(item.done ? t.dim : t.foreground).when(item.done, (el) => el.line_through())
            .on_click((e, cx) => { if (e.click_count === 2) this.startEdit(item, cx); })
            .child(item.text))
          .when(Boolean(item.url), (el) => el.child(h_flex().pt(3).child(
            h_flex().id(`url-${item.id}`).h(19).max_w_full().px(6).gap(4).items_center().rounded(5).border_1().border_color(tint ? wash(tint, "66") : t.border)
              .when(Boolean(tint), (el) => el.bg(wash(tint, "1f")))
              .text_size(11).text_color(item.done ? t.dim : t.muted).cursor_pointer().tooltip(item.url)
              .hover((s) => s.bg(tint ? wash(tint, "40") : t.hover).text_color(t.foreground))
              .on_click((_e, cx) => { cx.stop_propagation(); this.open(item.url, cx); })
              .child(svg(icon("link")).size(10).flex_none().text_color(tint ?? (item.done ? t.dim : t.muted)))
              .child(div().min_w(0).truncate().child(siteName(item.url))))));

    const action = (id, name, tip, hoverColor, onClick) => div().id(`${id}-${item.id}`).size(22).flex_none().tooltip(tip)
      .flex().items_center().justify_center().rounded(5).text_color(t.dim)
      .hover((s) => s.bg(t.hover).text_color(hoverColor))
      .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); })
      .child(svg(icon(name)).size(13));
    const actions = h_flex().flex_none().gap(2)
      .when(this.hovered !== item.id || editing || Boolean(this.drag?.at), (el) => el.invisible())
      .child(action("move", "move", `Move to ${nextGroup(item).name}`, t.foreground, (cx) => { save(moveItem(items(), item.id, nextGroup(item).id)); cx.notify(); }))
      .child(action("edit", "pencil", "Edit", t.foreground, (cx) => this.startEdit(item, cx)))
      .child(action("del", "trash", "Delete", t.blocked, (cx) => { this.remove(item.id); cx.notify(); }));

    const moving = Boolean(this.drag?.at), spot = this.drag?.spot;
    return this.track(h_flex(), item.id).id(`row-${item.id}`).relative().min_h(32).px(10).gap(8).items_center()
      .rounded(6).when(!editing && !moving, (el) => el.hover((s) => s.bg(t.hover)))
      .when(moving && this.drag.id === item.id, (el) => el.opacity(0.3))
      .when(!editing, (el) => el.on_mouse_down("left", (e) => {
        this.boxes = new Map();
        this.drag = { id: item.id, from: e.position };
      }))
      .on_hover((h, cx) => { if (this.drag?.at) return; const next = h ? item.id : this.hovered === item.id ? null : this.hovered; if (next !== this.hovered) { this.hovered = next; cx.notify(); } })
      .child(box).child(body).child(actions)
      .when(spot?.before === item.id, (el) => el.child(this.line(t, "top")))
      .when(spot?.after === item.id, (el) => el.child(this.line(t, "bottom")));
  }

  // A group's heading and items. Always drawn, so an empty one can be dropped on.
  section(group, list, t) {
    const mine = inGroup(list, group.id), open = mine.filter((i) => !i.done).length;
    const spot = this.drag?.spot, here = spot?.group === group.id, color = t[group.color];
    return this.track(v_flex(), group.id).id(`group-${group.id}`).flex_none().pb(6)
      .child(h_flex().relative().h(28).px(10).gap(6).items_center().text_size(11.5)
        .child(div().size(7).flex_none().rounded(4).bg(color))
        .child(div().font_semibold().text_color(here ? t.foreground : color).child(group.name))
        .when(open > 0, (el) => el.child(div().h(16).px(6).flex().items_center().rounded(8).bg(wash(color)).text_size(10.5).text_color(color).child(String(open))))
        // First in the group: nothing of its kind is there to draw the line at.
        .when(here && !spot.before && !spot.after, (el) => el.child(this.line(t, "bottom"))))
      .when(!mine.length, (el) => el.child(div().px(10).pt(4).pb(4).text_size(11.5).text_color(t.dim).child("Nothing here")))
      .children(mine.map((i) => this.row(i, t)));
  }

  // The dragged item as a small label just under the pointer, clear of the line above it.
  lifted(t) {
    const at = this.drag?.at, item = at && items().find((i) => i.id === this.drag.id);
    if (!item) return null;
    const zoom = settings().zoom, wide = 220;
    return h_flex().absolute().left(Math.max(4, Math.min(at.x / zoom + 12, at.width / zoom - wide - 8))).top(at.y / zoom + 12)
      .max_w(wide).h(28).px(10).items_center().rounded(7).bg(t.raised).border_1().border_color(this.drag.spot ? colorOf(t, this.drag.spot.group) : t.input).shadow_md()
      .child(div().min_w(0).truncate().text_size(12).text_color(t.foreground).child(item.text));
  }

  // What Enter will add, when there is a link in the box.
  hint(t) {
    const made = parseEntry(this.input.value()).filter((i) => i.url);
    if (!made.length) return null;
    return h_flex().px(3).gap(5).items_center().text_size(11.5).text_color(t.dim)
      .child(svg(icon("link")).size(11).flex_none())
      .child(div().flex_1().min_w(0).truncate().child(made.length > 1
        ? `Enter adds ${made.length} links`
        : `Enter adds “${made[0].text}” · ${siteName(made[0].url)}`));
  }

  render() {
    const t = theme();
    const hint = this.hint(t), lifted = this.lifted(t);
    const stop = (_e, cx) => cx.stop_propagation();
    const list = items();
    const open = list.filter((i) => !i.done), done = list.filter((i) => i.done);
    return v_flex().id("todo-root")
      .when(Boolean(this.overlay), (el) => el.key_context("TodoWindow").track_focus(this.handle))
      .relative()
      .on_window_mouse_move((e, cx) => this.dragTo(e, cx))
      .on_window_mouse_up("left", (_e, cx) => this.drop(cx))
      .when(Boolean(lifted), (el) => el.cursor_grabbing())
      .size_full().min_h(0).bg(t.surface).text_size(12.5)
      .child(h_flex().h(40).flex_none().px(12).gap(8).items_center().border_b(1).border_color(t.border)
        .child(svg(icon("todo")).size(14).text_color(t.muted))
        .child(div().font_semibold().text_color(t.foreground).child("Todo"))
        .child(div().text_color(t.dim).child(list.length ? `${open.length} open` : ""))
        .child(div().flex_1())
        .when(done.length > 0, (el) => el.child(
          div().id("clear-done").px(8).h(24).flex().items_center().rounded(5).text_size(12).text_color(t.muted)
            .hover((s) => s.bg(t.hover).text_color(t.foreground))
            .on_click((_e, cx) => { save(open); cx.notify(); })
            .child(`Clear ${done.length} done`)))
        .when(Boolean(this.overlay), (el) => el.child(div().text_size(11).text_color(t.dim).child("Esc close"))))
      // A window moves when dragged by its header. Below it a drag selects text instead.
      .child(v_flex().flex_1().min_h(0).when(Boolean(this.overlay), (el) => el.on_mouse_down("left", stop))
      .child(v_flex().flex_none().p(10).gap(6)
        .child(Input.new(this.input).h(30).px(8).rounded(6).border_1().border_color(t.input)
          .bg(t.background).text_size(12.5).text_color(t.foreground))
        .child(h_flex().items_center().child(div().pl(3).pr(4).text_size(11.5).text_color(t.dim).child("Add to"))
          .child(this.groups(t, "to", this.group, (g, cx) => this.pick(g, cx))))
        .when(Boolean(hint), (el) => el.child(hint)))
      .child(v_flex().id("todo-list").flex_1().min_h(0).px(4).pb(8).overflow_y_scrollbar()
        .children(GROUPS.map((g) => this.section(g, list, t)))))
      .when(Boolean(lifted), (el) => el.child(lifted));
  }
}
