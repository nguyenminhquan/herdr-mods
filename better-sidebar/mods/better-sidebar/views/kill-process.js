// "Kill this process?", or several, a dialog the Processes tab opens with `items`. It asks each
// one and everything under it to quit (SIGTERM), and offers to force those that don't (SIGKILL).
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, theme } from "herdr";
import { killPlan, survivors } from "../processes/model.js";
import { readRows, signal } from "../processes/scan.js";
import { TEXT } from "./ui.js";

const LOOKS = 6;
const PAUSE = 400;

export class KillProcess {
  init(_props, cx) {
    this.state = "ask"; // ask, wait, stuck, over
    this.ids = null;
    this.note = null;
    this.kept = 0;
    this.handle = cx.focus_handle();
    this.handle.focus();
  }

  close() {
    closeOverlay(props().overlay);
  }

  confirm(cx) {
    if (this.state === "wait") return;
    if (this.state === "over") return this.close();
    const force = this.state === "stuck";
    this.state = "wait";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        if (await this.end(force, cx)) {
          if (!this.kept) return this.close();
          this.state = "over";
          this.note = `The rest ended. ${this.keptNote()}`;
        }
      } catch (e) {
        this.state = "over";
        this.note = `Couldn't finish: ${e.message}`;
      }
      cx.notify();
    });
  }

  keptNote() {
    return this.kept === 1
      ? "Herdr itself runs under one of these, so it was left alone."
      : `Herdr itself runs under ${this.kept} of these, so they were left alone.`;
  }

  // True once they're all gone. The list may be seconds old and pids are reused, so
  // it signals only what a fresh look says are the same processes.
  async end(force, cx) {
    const { items } = props();
    const rows = await readRows();
    if (!force) {
      const plan = killPlan(rows, items);
      this.kept = plan.kept;
      if (!plan.pids.length) {
        this.state = "over";
        this.note = plan.kept ? this.keptNote() : items.length > 1 ? "They had already ended." : "It had already ended.";
        return false;
      }
      this.ids = rows.filter((r) => plan.pids.includes(r.pid)).map((r) => r.id);
    }
    const alive = survivors(rows, this.ids).map((r) => r.pid);
    if (!alive.length) return true;
    const sent = await signal(force ? "KILL" : "TERM", alive);
    let still = alive.length;
    for (let i = 0; i < LOOKS; i++) {
      await cx.sleep(PAUSE);
      still = survivors(await readRows(), this.ids).length;
      if (!still) return true;
    }
    this.state = "stuck";
    this.note = `${still === 1 ? "1 process is" : `${still} processes are`} still running.`;
    if (sent.code !== 0 && sent.stderr.trim()) this.note += ` ${sent.stderr.trim()}`;
    return false;
  }

  render() {
    const t = theme();
    const items = props()?.items ?? [];
    const total = items.reduce((sum, item) => sum + item.count, 0);
    const about = (item) =>
      `pid ${item.pid}${item.count > 1 ? ` and ${item.count - 1} under it` : ""}${item.folder ? `, in ${item.folder}` : ""}`;
    const button = (id, text, bg, fg, onClick) =>
      h_flex()
        .id(id)
        .h(32)
        .px(14)
        .items_center()
        .rounded(8)
        .border_1()
        .border_color(id === "kill-no" ? t.input : bg)
        .bg(bg)
        .text_color(fg)
        .cursor_pointer()
        .hover((s) => s.opacity(0.88))
        .on_click(onClick)
        .child(text);
    const yes = { ask: "Kill", wait: "Killing…", stuck: "Force kill", over: "Close" }[this.state];
    return v_flex()
      .id("kill-process")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "enter") this.confirm(cx);
        else if (e.key === "escape") this.close();
        else return;
        cx.stop_propagation();
      })
      .size_full()
      .min_h(0)
      .p(18)
      .gap(10)
      .rounded(8)
      .bg(t.popover)
      .text_size(TEXT.body)
      .child(
        div()
          .flex_none()
          .text_size(15)
          .font_semibold()
          .text_color(t.foreground)
          .child(total > 1 ? `Kill ${total} processes?` : "Kill this process?"),
      )
      .child(
        v_flex()
          .id("kill-what")
          .flex_1()
          .min_h(0)
          .gap(8)
          .overflow_y_scrollbar()
          .children(
            items.map((item) =>
              v_flex()
                .flex_none()
                .gap(2)
                .child(div().text_color(t.foreground).child(item.name))
                .child(div().text_size(TEXT.small).text_color(t.muted).child(about(item))),
            ),
          ),
      )
      // Outside the list, so a long one can't scroll it out of sight.
      .when(Boolean(this.note), (el) =>
        el.child(div().flex_none().text_size(TEXT.small).text_color(t.blocked).child(this.note)),
      )
      .child(
        h_flex()
          .flex_none()
          .justify_end()
          .gap(8)
          .text_size(TEXT.small)
          .when(this.state !== "over", (el) =>
            el.child(button("kill-no", "Cancel", t.raised, t.foreground, () => this.close())),
          )
          .child(button("kill-yes", yes, t.solid, t.solid_foreground, (_e, cx) => this.confirm(cx))),
      );
  }
}
