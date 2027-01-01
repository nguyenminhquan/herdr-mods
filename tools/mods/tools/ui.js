// Shared look for the tools: cards, rows that copy on click, small buttons.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { notify, settings } from "herdr";

export const icon = (name) => `mods/tools/${name}.svg`;
// A theme color thinned to a wash, to put behind text.
export const wash = (color, alpha = "26") => color + alpha;
export const mono = () => settings().font_family ?? "JetBrains Mono";

export function copy(cx, text, what = String(text)) {
  cx.write_to_clipboard(String(text));
  notify({ title: "Copied", body: what.length > 80 ? `${what.slice(0, 77)}…` : what, level: "info", timeout: 1500 });
}

export const paste = (cx) => cx.read_from_clipboard() ?? "";

export function iconButton(t, id, name, label, action) {
  return div()
    .id(id)
    .size(22)
    .flex_none()
    .flex()
    .items_center()
    .justify_center()
    .rounded(5)
    .text_color(t.dim)
    .cursor_pointer()
    .tooltip(label)
    .hover((s) => s.bg(t.hover).text_color(t.foreground))
    .on_click((_e, cx) => { cx.stop_propagation(); action(cx); })
    .child(svg(icon(name)).size(13));
}

export function textButton(t, id, label, action, iconName) {
  return h_flex()
    .id(id)
    .h(24)
    .px(8)
    .gap(5)
    .flex_none()
    .items_center()
    .rounded(6)
    .border_1()
    .border_color(t.border)
    .text_size(12)
    .text_color(t.muted)
    .cursor_pointer()
    .hover((s) => s.bg(t.hover).text_color(t.foreground))
    .on_click((_e, cx) => action(cx))
    .when(Boolean(iconName), (el) => el.child(svg(icon(iconName)).size(12)))
    .child(label);
}

// `color`: a dot before the title.
export function card(t, title, right, color) {
  const head = h_flex()
    .h(30)
    .px(10)
    .gap(6)
    .flex_none()
    .items_center()
    .border_b(1)
    .border_color(t.border)
    .when(Boolean(color), (el) => el.child(div().size(6).flex_none().rounded(3).bg(color)))
    .child(div().text_size(11.5).font_semibold().text_color(t.muted).child(title))
    .child(div().flex_1());
  return v_flex()
    .mx(8)
    .mt(8)
    .flex_none()
    .rounded(8)
    .border_1()
    .border_color(t.border)
    .bg(t.background)
    .child(right ? head.children([right].flat()) : head);
}

// A label and a value; clicking the row copies the value.
export function copyRow(t, id, label, value, opts = {}) {
  return h_flex()
    .id(id)
    .min_h(28)
    .px(10)
    .py(4)
    .gap(10)
    .items_center()
    .cursor_pointer()
    .tooltip("Click to copy")
    .hover((s) => s.bg(t.hover))
    .on_click((_e, cx) => copy(cx, value))
    .child(div().w(opts.labelWidth ?? 92).flex_none().text_size(11.5).text_color(t.dim).child(label))
    .child(
      div()
        .flex_1()
        .min_w(0)
        .text_size(12.5)
        .font_family(mono())
        .text_color(opts.color ?? t.foreground)
        .child(String(value)),
    )
    .child(svg(icon("copy")).size(12).flex_none().text_color(t.dim));
}

export function pill(t, text, color) {
  return h_flex()
    .h(20)
    .px(7)
    .gap(5)
    .flex_none()
    .items_center()
    .rounded(10)
    .border_1()
    .border_color(t.border)
    .text_size(11)
    .text_color(color ?? t.muted)
    .child(div().size(6).rounded(3).bg(color ?? t.dim))
    .child(text);
}

// A single-line input in a frame, with an icon.
export function inputFrame(t, input, iconName) {
  return h_flex()
    .h(30)
    .flex_1()
    .min_w(0)
    .px(8)
    .gap(6)
    .items_center()
    .rounded(7)
    .border_1()
    .border_color(t.input)
    .bg(t.background)
    .when(Boolean(iconName), (el) => el.child(svg(icon(iconName)).size(13).flex_none().text_color(t.dim)))
    .child(input.flex_1().h_full().text_size(12.5).text_color(t.foreground));
}
