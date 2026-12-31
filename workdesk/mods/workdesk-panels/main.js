// Workdesk panels: buttons beside Herdr's Files and Changes for more side panels, and an
// arrow that folds them away. The layout's block lists them in its props:
//   { "buttons": [{ "panel": "<id in the panel-body stack>", "label", "icon" }] }
// A button shows only when that panel's mod is installed, so a shared layout can offer
// panels that only some machines have.
import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { appHome, checking, layout, props, readTextFile, run, settings, spaces, theme } from "herdr";
import { PanelMemory } from "./memory.js";

const BLOCK = "extra-panels";
// As tall as Herdr's tabs, so the buttons line up with Files and Changes.
const TAB_HEIGHT = 35;
const RIGHT = 12;
const RECHECK = 10000;

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

const modOf = (node) => node?.content?.mod ?? (node?.children ?? []).map(modOf).find(Boolean) ?? null;

function saved(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    return value && typeof value === typeof fallback && !Array.isArray(value) ? value : fallback;
  } catch {
    return fallback;
  }
}

export default class WorkdeskPanels extends View {
  init(_props, cx) {
    this.installed = [];
    this.folded = saved("folded", false);
    this.memory = new PanelMemory(saved("panels", {}));
    if (checking()) return;
    cx.spawn(async (cx) => {
      for (;;) {
        await this.look(cx);
        await cx.sleep(RECHECK);
      }
    });
  }

  // Which of the layout's extra panels have their mod here.
  async look(cx) {
    const root = layout();
    const found = [];
    for (const b of props()?.buttons ?? []) {
      const mod = modOf(find(root, b.panel));
      if (mod && (await readTextFile(`${appHome()}/mods/${mod}/mod.json`).catch(() => null)) !== null) found.push(b);
    }
    if (found.map((b) => b.panel).join() === this.installed.map((b) => b.panel).join()) return;
    this.installed = found;
    cx.notify();
  }

  keep(result) {
    if (result.changed) localStorage.setItem("panels", JSON.stringify(this.memory.saved));
  }

  open(panel) {
    run("layout.select", { stack: "panel-body", child: panel });
    run("layout.show", { id: "panel" });
  }

  follow(space, now, cx) {
    const result = this.memory.step({ space, now, extras: this.installed.map((b) => b.panel), at: Date.now() });
    this.keep(result);
    if (result.show) this.open(result.show);
    if (result.wait) {
      this.timer?.cancel();
      this.timer = cx.timer.after(result.wait + 5, (cx) => { this.timer = null; cx.notify(); });
    }
  }

  // The block is exactly as wide as its buttons, and a hairline without any.
  fit(width) {
    const px = width ? Math.ceil(width / settings().zoom) + RIGHT : 1;
    const now = find(layout(), BLOCK)?.size?.px;
    if (now !== undefined && Math.abs(now - px) > 0.5) run("layout.resize", { id: BLOCK, px });
  }

  render(cx) {
    const t = theme();
    const root = layout();
    const panel = find(root, "panel");
    const now = panel && !panel.hidden ? find(root, "panel-body")?.active ?? null : null;
    const space = spaces().find((s) => s.active)?.id;
    if (this.installed.length) this.follow(space, now, cx);
    const stop = (_e, cx) => cx.stop_propagation();

    const button = ({ panel: id, label, icon }) => {
      const on = now === id;
      return h_flex().id(`extra-${id}`).h(28).px(9).gap(6).flex_none().items_center().rounded(7)
        .accessibility_label(label).text_size(12.5).whitespace_nowrap()
        .when(on, (el) => el.bg(t.selected)).text_color(on ? t.foreground : t.muted)
        .hover((s) => s.bg(t.hover)).on_mouse_down("left", stop)
        .on_click(() => {
          if (space) this.keep(this.memory.choose(space, on ? null : id));
          if (on) run("layout.hide", { id: "panel" });
          else this.open(id);
        })
        .when(Boolean(icon), (el) => el.child(svg(icon).size(14).flex_none())).child(label);
    };
    const arrow = () => {
      const label = this.folded ? "Show more panels" : "Fold panel buttons";
      return div().id("extra-fold").size(24).flex_none().flex().items_center().justify_center().rounded(6)
        .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
        .accessibility_label(label).tooltip(label).on_mouse_down("left", stop)
        .on_click((_e, cx) => {
          this.folded = !this.folded;
          localStorage.setItem("folded", JSON.stringify(this.folded));
          cx.notify();
        })
        .child(svg(`mods/workspace-chrome/chevron-${this.folded ? "left" : "right"}.svg`).size(14));
    };
    // Folded, the open panel's button stays, so it can still be closed from here.
    const shown = this.installed.filter((b) => !this.folded || b.panel === now);
    const row = h_flex().id("extra-row").h(TAB_HEIGHT).flex_none().items_center()
      .on_size_change(({ width }) => this.fit(width));
    if (this.installed.length) row.child(arrow()).children(shown.map(button));
    return h_flex().id("extra-panels").size_full().items_end().overflow_hidden().child(row);
  }
}
