// The time now in one other time zone, shown under the epoch converter. Herdr's
// JavaScript has no time zone data, so the zones and their offsets come from the
// system (`date` and its zone list), which keeps daylight saving right.
import { div } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { exec, checking } from "herdr";
import { parseZones, searchZones, parseOffset, zoneTime, zoneIso, offsetText, compareOffset } from "./lib.js";
import { card, copy, iconButton, inputFrame, mono } from "./ui.js";

const KEY = "zone";
const SHOWN = 6;
const FILES = 'cd /usr/share/zoneinfo && cat iso3166.tab && echo "@@" && cat zone.tab';

export class ZoneClock {
  constructor() {
    this.zones = null;
    this.error = null;
    this.now = null; // { zone, offset, name }: the chosen zone's offset, as last read
    this.zone = null;
    try { this.zone = localStorage.getItem(KEY) || null; } catch {}
    this.input = InputState.new({ placeholder: "City, country or zone: Tokyo, Vietnam, UTC" });
    this.input.on("change", (_e, cx) => cx.notify());
    this.input.on("submit", (_e, cx) => {
      const first = this.found()[0];
      if (first) this.choose(first.id, cx);
    });
  }

  start(cx) {
    if (checking()) return;
    cx.spawn(async (cx) => {
      try {
        const r = await exec("sh", ["-c", FILES]);
        if (r.code !== 0) throw new Error(r.stderr.trim());
        const [countries, zones] = r.stdout.split("\n@@\n");
        this.zones = parseZones(zones, countries);
        // Only a listed zone: `date` answers UTC for a name it doesn't know.
        if (this.zone && !this.zones.some((z) => z.id === this.zone)) this.zone = null;
        this.read(cx);
      } catch {
        this.error = "Couldn't read this system's time zones.";
      }
      cx.notify();
    });
  }

  // Once a minute is enough to follow a daylight saving change.
  tick(cx) {
    if (this.zones && Math.floor(Date.now() / 60e3) !== this.readAt) this.read(cx);
  }

  read(cx) {
    const zone = this.zone;
    if (!zone) return;
    this.readAt = Math.floor(Date.now() / 60e3);
    cx.spawn(async (cx) => {
      let now = null;
      try {
        const r = await exec("sh", ["-c", 'TZ="$1" date "+%z %Z"', "zone", zone]);
        const [offset, name] = r.stdout.trim().split(" ");
        now = { zone, offset: parseOffset(offset), name };
      } catch {}
      // Another zone may have been chosen meanwhile.
      if (zone !== this.zone) return;
      if (now && now.offset !== null) { this.now = now; this.error = null; }
      else if (this.now?.zone !== zone) this.error = `Couldn't read the time in ${zone}.`;
      cx.notify();
    });
  }

  found() {
    return this.zones ? searchZones(this.zones, this.input.value()).slice(0, SHOWN) : [];
  }

  choose(id, cx) {
    this.zone = id;
    this.error = null;
    try { localStorage.setItem(KEY, id); } catch {}
    this.input.set_value("");
    this.read(cx);
    cx.notify();
  }

  clear(cx) {
    this.zone = null;
    this.now = null;
    this.error = null;
    try { localStorage.removeItem(KEY); } catch {}
    cx.notify();
  }

  render(t, ms) {
    const text = this.input.value().trim();
    const shown = this.now?.zone === this.zone ? this.now : null;
    const message = (words, color) => div().px(12).py(10).text_size(12).text_color(color).child(words);
    const out = card(t, "Time zone", [
      ...(shown ? [iconButton(t, "zone-copy", "copy", "Copy time with offset", (cx) => copy(cx, zoneIso(Date.now(), shown.offset)))] : []),
      ...(this.zone ? [iconButton(t, "zone-clear", "x", "Clear time zone", (cx) => this.clear(cx))] : []),
    ], t.ansi6);
    // While searching, the matches take the clock's place, so they fit without scrolling.
    if (text) out.child(div().h(8));
    else if (this.error) out.child(message(this.error, t.ansi1));
    else if (shown) out.child(this.clock(t, shown, ms));
    else out.child(message(this.zone ? "Reading…" : "Choose a zone to see its time.", t.dim));
    return out
      .child(h_flex().p(8).pt(0).child(inputFrame(t, Input.new(this.input), "search")))
      .when(Boolean(text), (el) => el.child(this.results(t)));
  }

  clock(t, { zone, offset, name }, ms) {
    const { time, date } = zoneTime(ms, offset);
    const place = zone.split("/").pop().replaceAll("_", " ");
    // Zones without an abbreviation give their offset again as the name.
    const abbreviation = /^[A-Za-z]+$/.test(name ?? "") && name !== zone ? `${name}, ` : "";
    return v_flex()
      .id("zone-now")
      .px(12)
      .pt(10)
      .pb(10)
      .cursor_pointer()
      .tooltip("Click to copy")
      .on_click((_e, cx) => copy(cx, zoneIso(Date.now(), offset)))
      .child(
        h_flex()
          .pb(4)
          .items_end()
          .gap(8)
          .child(div().text_size(26).font_semibold().font_family(mono()).text_color(t.ansi6).child(time))
          .child(div().pb(5).flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(place)),
      )
      .child(div().text_size(11.5).text_color(t.muted).child(`${date}  (${abbreviation}GMT${offsetText(offset)})  ·  ${compareOffset(offset, -new Date(ms).getTimezoneOffset())}`));
  }

  results(t) {
    const found = this.found();
    const list = v_flex().border_t(1).border_color(t.border).py(4);
    if (!found.length) return list.child(div().px(10).py(6).text_size(12).text_color(t.dim).child(this.zones ? "No zone matches" : "Reading zones…"));
    return list.children(
      found.map((z) =>
        h_flex()
          .id(`zone-${z.id}`)
          .h(28)
          .px(10)
          .gap(10)
          .items_center()
          .cursor_pointer()
          .hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => this.choose(z.id, cx))
          .child(div().flex_none().text_size(12.5).text_color(t.foreground).child(z.id.replaceAll("_", " ")))
          .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child([z.country, z.note].filter(Boolean).join(" · "))),
      ),
    );
  }
}
