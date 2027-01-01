// Generate: a UUID v4, and a random string to use as a password. Both come from the
// system's secure random source. Only the choices are saved, never what was made.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { uuid4, randomString, stringBits, strength, CHAR_SETS, LENGTH } from "./lib.js";
import { card, copy, iconButton, textButton, pill, mono, wash } from "./ui.js";

const KEY = "generate";
const PRESETS = [16, 24, 32, 64];
const DEFAULTS = { length: 20, sets: ["lower", "upper", "digits", "symbols"], clear: false };

function savedOptions() {
  try {
    const o = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    const sets = CHAR_SETS.map((s) => s.id).filter((id) => o.sets?.includes(id));
    return {
      length: Number.isInteger(o.length) ? Math.min(LENGTH.max, Math.max(LENGTH.min, o.length)) : DEFAULTS.length,
      sets: sets.length ? sets : DEFAULTS.sets,
      clear: o.clear === true,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

export class GenerateTool {
  constructor() {
    this.options = savedOptions();
    this.uuid = uuid4();
    this.text = this.make();
  }

  // Nothing to type into here: the window takes the keyboard, so Esc still works.
  focus() {
    return false;
  }

  make() {
    return randomString(this.options);
  }

  change(patch, cx) {
    this.options = { ...this.options, ...patch };
    try { localStorage.setItem(KEY, JSON.stringify(this.options)); } catch {}
    this.text = this.make();
    cx.notify();
  }

  resize(length, cx) {
    this.change({ length: Math.min(LENGTH.max, Math.max(LENGTH.min, length)) }, cx);
  }

  // The last set stays on: a string needs something to be made of.
  toggle(id, cx) {
    const on = this.options.sets.includes(id);
    if (on && this.options.sets.length === 1) return;
    this.change({ sets: CHAR_SETS.map((s) => s.id).filter((s) => (s === id ? !on : this.options.sets.includes(s))) }, cx);
  }

  render(t) {
    return v_flex().pb(8).child(this.uuidCard(t)).child(this.stringCard(t));
  }

  // The value itself; clicking copies it. The notice names it instead of showing it.
  // Each character is drawn alone: a coding font would join pairs such as .= or -> into
  // one sign, and a password must read as it is. It also lets a long one wrap anywhere.
  value(t, id, text, what) {
    return h_flex()
      .flex_wrap()
      .id(id)
      .px(10)
      .py(10)
      .text_size(13.5)
      .font_family(mono())
      .text_color(t.foreground)
      .cursor_pointer()
      .tooltip("Click to copy")
      .hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => copy(cx, text, what))
      .children([...text].map((c) => div().flex_none().child(c)));
  }

  uuidCard(t) {
    return card(t, "UUID v4", [
      iconButton(t, "gen-uuid-new", "refresh", "New UUID", (cx) => { this.uuid = uuid4(); cx.notify(); }),
      iconButton(t, "gen-uuid-copy", "copy", "Copy UUID", (cx) => copy(cx, this.uuid, "UUID")),
    ], t.ansi2).child(this.value(t, "gen-uuid", this.uuid, "UUID"));
  }

  chip(t, id, label, on, action, tooltip) {
    return div()
      .id(id)
      .h(24)
      .px(10)
      .flex()
      .flex_none()
      .items_center()
      .rounded(6)
      .cursor_pointer()
      .text_size(12)
      .border_1()
      .when(Boolean(tooltip), (el) => el.tooltip(tooltip))
      .when(on, (el) => el.border_color(wash(t.ansi2, "66")).bg(wash(t.ansi2)).text_color(t.foreground))
      .when(!on, (el) => el.border_color(t.border).text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)))
      .on_click((_e, cx) => action(cx))
      .child(label);
  }

  stringCard(t) {
    const { length, sets, clear } = this.options;
    const bits = stringBits(this.options);
    const level = strength(bits);
    const color = { weak: t.ansi1, fair: t.ansi3, strong: t.ansi2 }[level];
    const row = () => h_flex().px(8).pb(8).gap(6).items_center().flex_wrap();
    const label = (text) => div().w(56).flex_none().pl(2).text_size(11.5).text_color(t.dim).child(text);
    return card(t, "Password", [
      iconButton(t, "gen-text-new", "refresh", "New password", (cx) => { this.text = this.make(); cx.notify(); }),
      iconButton(t, "gen-text-copy", "copy", "Copy password", (cx) => copy(cx, this.text, "Password")),
    ], t.ansi2)
      .child(this.value(t, "gen-text", this.text, "Password"))
      .child(row().child(pill(t, `${level[0].toUpperCase()}${level.slice(1)} · ${Math.floor(bits)} bits`, color)))
      .child(
        row()
          .child(label("Length"))
          .child(textButton(t, "gen-shorter", "−", (cx) => this.resize(length - 1, cx)))
          .child(div().w(30).flex().justify_center().text_size(12.5).font_family(mono()).text_color(t.foreground).child(String(length)))
          .child(textButton(t, "gen-longer", "+", (cx) => this.resize(length + 1, cx)))
          .child(div().w(4))
          .children(PRESETS.map((n) => this.chip(t, `gen-len-${n}`, String(n), n === length, (cx) => this.resize(n, cx)))),
      )
      .child(
        row()
          .child(label("Use"))
          .children(CHAR_SETS.map((s) => this.chip(t, `gen-set-${s.id}`, s.name, sets.includes(s.id), (cx) => this.toggle(s.id, cx)))),
      )
      .child(
        row()
          .child(label("Avoid"))
          .child(this.chip(t, "gen-clear", "Look-alikes", clear, (cx) => this.change({ clear: !clear }, cx), "Leave out 0 O o, 1 l I and |")),
      );
  }
}
