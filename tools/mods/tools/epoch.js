// Epoch converter, after epochconverter.com: the current timestamp, and one box
// that reads a timestamp in any unit (s, ms, µs, ns) or a date and shows both ways.
// Under them, the time now in a chosen time zone.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { readTime, fmtLocal, fmtUtc, offsetLabel, relative } from "./lib.js";
import { card, copyRow, copy, iconButton, inputFrame, textButton, mono, icon } from "./ui.js";
import { ZoneClock } from "./zone.js";

export class EpochTool {
  constructor() {
    this.input = InputState.new({ placeholder: "1700000000, 1700000000000 or 2024-01-02 15:04" });
    this.input.on("change", (_e, cx) => cx.notify());
    this.clock = new ZoneClock();
  }

  start(cx) {
    this.clock.start(cx);
  }

  tick(cx) {
    this.clock.tick(cx);
  }

  focus() {
    this.input.focus();
  }

  set(text, cx) {
    this.input.set_value(text);
    this.input.focus();
    cx.notify();
  }

  // Midnight today / tomorrow in local time, as seconds.
  day(offset) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + offset);
    return String(Math.floor(d.getTime() / 1e3));
  }

  render(t) {
    const now = Date.now();
    const sec = Math.floor(now / 1e3);
    const nowDate = new Date(now);
    const live = card(t, "Current epoch", iconButton(t, "epoch-copy-now", "copy", "Copy seconds", (cx) => copy(cx, sec)), t.ansi3)
      .child(
        h_flex()
          .id("epoch-now")
          .px(12)
          .pt(10)
          .pb(4)
          .items_end()
          .gap(8)
          .cursor_pointer()
          .tooltip("Click to copy")
          .on_click((_e, cx) => copy(cx, sec))
          .child(div().text_size(26).font_semibold().font_family(mono()).text_color(t.ansi3).child(String(sec)))
          .child(div().pb(5).text_size(11.5).text_color(t.dim).child("seconds")),
      )
      .child(
        div().px(12).pb(10).text_size(11.5).text_color(t.muted).child(`${fmtLocal(new Date(sec * 1e3))}  (GMT${offsetLabel(nowDate)})`),
      );

    const r = readTime(this.input.value(), now);
    const convert = card(t, "Convert", null, t.ansi2)
      .child(
        h_flex()
          .p(8)
          .gap(6)
          .items_center()
          .child(inputFrame(t, Input.new(this.input), "clock"))
          .when(Boolean(this.input.value()), (el) =>
            el.child(iconButton(t, "epoch-clear", "x", "Clear", (cx) => this.set("", cx))),
          ),
      )
      .child(
        h_flex()
          .px(8)
          .pb(8)
          .gap(6)
          .child(textButton(t, "epoch-fill-now", "Now", (cx) => this.set(String(Math.floor(Date.now() / 1e3)), cx)))
          .child(textButton(t, "epoch-fill-today", "Today 00:00", (cx) => this.set(this.day(0), cx)))
          .child(textButton(t, "epoch-fill-tomorrow", "Tomorrow 00:00", (cx) => this.set(this.day(1), cx))),
      )
      .when(Boolean(r), (el) => el.child(this.result(t, r, now)));

    return v_flex().pb(8).child(live).child(convert).child(this.clock.render(t, now));
  }

  result(t, r, now) {
    const body = v_flex().border_t(1).border_color(t.border).py(4);
    if (r.error) return body.child(div().px(10).py(6).text_size(12).text_color(t.ansi1).child(r.error));
    const d = new Date(r.ms);
    const how = {
      seconds: "Read as seconds",
      milliseconds: "Read as milliseconds",
      microseconds: "Read as microseconds",
      nanoseconds: "Read as nanoseconds",
      now: "Now",
      "local date": `Read as a local date (GMT${offsetLabel(d)}); add Z for UTC`,
      "date with zone": "Read as a date with its zone",
    }[r.how];
    return body
      .child(
        h_flex()
          .px(10)
          .py(4)
          .gap(5)
          .items_center()
          .text_size(11.5)
          .text_color(t.dim)
          .child(svg(icon("info")).size(12))
          .child(how),
      )
      .child(copyRow(t, "epoch-r-s", "Seconds", String(Math.floor(r.ms / 1e3))))
      .child(copyRow(t, "epoch-r-ms", "Milliseconds", String(Math.floor(r.ms))))
      .child(copyRow(t, "epoch-r-local", `Local ${offsetLabel(d)}`, fmtLocal(d)))
      .child(copyRow(t, "epoch-r-utc", "UTC", fmtUtc(d)))
      .child(copyRow(t, "epoch-r-iso", "ISO 8601", d.toISOString()))
      .child(copyRow(t, "epoch-r-rel", "Relative", relative(r.ms, now), { color: r.ms < now ? t.muted : t.foreground }));
  }
}
