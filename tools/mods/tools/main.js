// Tools: small utilities used every day, in a window (mod.open) or as a block in a
// layout's right panel. Each tool is a class with render(theme) and focus(), and
// if it needs them start(cx), once, and tick(cx), each second it shows. Add one to TOOLS
// to get a tab for it.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { appHome, checking, theme, layout, props, closeOverlay, nextCommand, readTextFile } from "herdr";
import { keepBound } from "./bound-keys.js";
import { EpochTool } from "./epoch.js";
import { JwtTool } from "./jwt.js";
import { GenerateTool } from "./generate.js";
import { icon, wash } from "./ui.js";

const TOOLS = [
  { id: "epoch", name: "Epoch", icon: "clock", color: "ansi3", make: () => new EpochTool() },
  { id: "jwt", name: "JWT", icon: "key", color: "ansi5", make: () => new JwtTool() },
  { id: "generate", name: "Generate", icon: "dices", color: "ansi2", make: () => new GenerateTool() },
];

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

export default class Tools extends View {
  init(_props, cx) {
    this.tools = Object.fromEntries(TOOLS.map((tool) => [tool.id, tool.make()]));
    let saved = null;
    try { saved = localStorage.getItem("tool"); } catch {}
    this.tool = this.tools[saved] ? saved : TOOLS[0].id;
    this.overlay = props()?.overlay ?? null;
    if (this.overlay) this.openWindow(cx);
    // The live clock and JWT expiry tick once a second, only while this shows.
    cx.timer.every(1000, (cx) => {
      if (!this.shown()) return;
      this.tools[this.tool].tick?.(cx);
      cx.notify();
    });
    for (const tool of Object.values(this.tools)) tool.start?.(cx);
  }

  // Ready to type or paste into, and Esc closes it from anywhere inside.
  openWindow(cx) {
    this.handle = cx.focus_handle();
    const bind = (cx) => cx.bind_keys([
      { keystroke: "escape", action: "tools.close", context: "ToolsWindow" },
      { keystroke: "escape", action: "tools.close", context: "ToolsWindow > Input" },
    ]);
    if (checking()) bind(cx);
    else cx.spawn(async (cx) => keepBound({ bind: () => bind(cx), read: () => readTextFile(`${appHome()}/keys.json`).catch(() => null), sleep: (ms) => cx.sleep(ms) }));
    cx.spawn(async () => {
      for (;;) if (String(await nextCommand()).split(".").pop() === "close") closeOverlay(this.overlay);
    });
    this.focusTool();
  }

  // A tool with nothing to type into says false: the window takes the keyboard.
  focusTool() {
    if (this.tools[this.tool].focus() === false) this.handle?.focus();
  }

  shown() {
    if (this.overlay) return true;
    const root = layout();
    const panel = find(root, "panel"), body = find(root, "panel-body");
    if (panel?.hidden) return false;
    if (body && body.active !== "tools") return false;
    return true;
  }

  pick(id, cx) {
    this.tool = id;
    try { localStorage.setItem("tool", id); } catch {}
    this.focusTool();
    cx.notify();
  }

  render() {
    const t = theme();
    const stop = (_e, cx) => cx.stop_propagation();
    return v_flex()
      .id("tools-root")
      .when(Boolean(this.overlay), (el) => el.key_context("ToolsWindow").track_focus(this.handle))
      .size_full()
      .min_h(0)
      .bg(t.surface)
      .text_size(12.5)
      .child(
        h_flex()
          .h(40)
          .flex_none()
          .px(12)
          .gap(8)
          .items_center()
          .border_b(1)
          .border_color(t.border)
          .child(svg(icon("tool")).size(15).flex_none().text_color(t.muted))
          .child(div().flex_1().font_semibold().child("Tools"))
          .when(Boolean(this.overlay), (el) => el.child(div().text_size(11).text_color(t.dim).child("Esc close"))),
      )
      .child(
        h_flex()
          .mx(8)
          .mt(8)
          .p(2)
          .gap(2)
          .flex_none()
          .rounded(8)
          .bg(t.background)
          .border_1()
          .border_color(t.border)
          .children(
            TOOLS.map((tool) => {
              const on = tool.id === this.tool;
              return h_flex()
                .id(`tools-tab-${tool.id}`)
                .flex_1()
                .h(24)
                .gap(5)
                .justify_center()
                .items_center()
                .rounded(6)
                .cursor_pointer()
                .text_size(12)
                .font_medium()
                .when(on, (el) => el.bg(wash(t[tool.color])).text_color(t[tool.color]))
                .when(!on, (el) => el.text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)))
                .on_click((_e, cx) => this.pick(tool.id, cx))
                .child(svg(icon(tool.icon)).size(13))
                .child(tool.name);
            }),
          ),
      )
      .child(
        v_flex()
          .id(`tools-body-${this.tool}`)
          .flex_1()
          .min_h(0)
          .overflow_y_scrollbar()
          // A window moves when dragged; in here a drag selects text instead.
          .when(Boolean(this.overlay), (el) => el.on_mouse_down("left", stop))
          .child(this.tools[this.tool].render(t)),
      );
  }
}
