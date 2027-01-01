// Scratchpad: write a message before an agent gets it. Enter is a new line,
// Cmd+Enter (Ctrl+Enter on Linux and Windows) sends. Drafts are kept in shared state until sent or cleared.
// - A window (mod.open): sends to the agent in the focused pane; Esc closes it.
// - A tab (tab.new with props {draft, to}): its own draft; pick the agent in the tab.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, TextareaState, Textarea } from "gpui-base";
import { agents, appHome, checking, closeOverlay, focused, hc, nextCommand, panes, props, readTextFile, setShared, settings, shared, theme, window } from "herdr";
import { keepBound } from "./bound-keys.js";

const SAVE_DELAY = 400;
const mac = () => window()?.platform === "macos";

const label = (a) => a.pane_name || a.title || a.program?.name || a.address;

function reason(r) {
  try { return JSON.parse(r.stderr || r.stdout).error.message; } catch {}
  return (r.stderr || r.stdout || "").trim() || `hc send failed (${r.code})`;
}

export default class Scratchpad extends View {
  init(_props, cx) {
    this.tab = !props()?.overlay;
    this.key = props()?.draft ? `scratchpad.draft.${props().draft}` : "scratchpad.draft";
    this.to = props()?.to ?? null;
    this.typing = false;
    this.saved = shared(this.key) ?? "";
    this.edits = 0;
    this.sending = false;
    this.note = null;
    this.area = TextareaState.new({ value: this.saved, placeholder: "Write your message…" });
    this.area.on("change", (_e, cx) => this.changed(cx));
    this.area.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.area.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });
    this.handle = cx.focus_handle();
    // "Scratchpad > Input" outranks the plain Input and global bindings (shift-enter splits a pane).
    const bind = (cx) => cx.bind_keys([
      { keystroke: mac() ? "cmd-enter" : "ctrl-enter", action: "scratchpad.send", context: "Scratchpad > Input" },
      { keystroke: "shift-enter", action: "scratchpad.newline", context: "Scratchpad > Input" },
      // Only a window closes. Also after a click beside the text, when that has the keyboard.
      { keystroke: "escape", action: "scratchpad.close", context: "ScratchpadWindow > Input" },
      { keystroke: "escape", action: "scratchpad.close", context: "ScratchpadWindow" },
    ]);
    if (checking()) bind(cx);
    else cx.spawn(async (cx) => keepBound({ bind: () => bind(cx), read: () => readTextFile(`${appHome()}/keys.json`).catch(() => null), sleep: (ms) => cx.sleep(ms) }));
    cx.spawn(async (cx) => {
      for (;;) {
        const c = String(await nextCommand()).split(".").pop();
        if (c === "focus") this.area.focus();
        else if (c === "close") { if (!this.tab) this.dismiss(); }
        // A window and a tab can both be shown: only the one being typed in acts.
        else if (!this.typing) continue;
        else if (c === "send") this.send(cx);
        else if (c === "newline") this.area.replace("\n");
      }
    });
    // A reload must not take the keyboard from a terminal beside this tab.
    const mine = () => !this.tab || panes().find((p) => p.focused)?.mod === "scratchpad";
    if (mine()) this.area.focus();
    // Herdr focuses a new tab's pane a moment after this runs.
    for (const ms of [150, 600]) cx.timer.after(ms, () => { if (!this.typing && mine()) this.area.focus(); });
  }

  // Agents only: hc send presses Enter, and in a plain shell that would run the text.
  target() {
    const f = focused();
    const terminal = this.tab ? this.to : f?.shown ?? f?.terminal;
    return terminal ? agents().find((a) => a.address === terminal) ?? null : null;
  }

  close() { this.save(); }

  save() {
    const text = this.area.value();
    if (text === this.saved) return;
    this.saved = text;
    setShared(this.key, text || null);
  }

  changed(cx) {
    const edit = ++this.edits;
    this.note = null;
    cx.timer.after(SAVE_DELAY, () => { if (edit === this.edits) this.save(); });
    cx.notify();
  }

  dismiss() {
    this.save();
    const id = props()?.overlay;
    if (id) closeOverlay(id);
  }

  say(text, error, cx) { this.note = { text, error }; cx.notify(); }

  send(cx) {
    const text = this.area.value();
    if (this.sending || !text.trim()) return;
    const to = this.target();
    if (!to) return this.say(this.tab ? "Pick an agent first." : "Click an agent's pane first, then send.", true, cx);
    this.save();
    this.sending = true;
    this.say(`Sending to ${label(to)}…`, false, cx);
    cx.spawn(async (cx) => {
      let error = null;
      try {
        const r = await hc(["send", to.address, "--", text]);
        if (r.code !== 0) error = reason(r);
      } catch (e) { error = `${e?.message ?? e}. Check the agent before sending again.`; }
      this.sending = false;
      if (error) return this.say(error, true, cx);
      if (this.area.value() !== text) return this.say("Sent. Your newer edits are still here.", false, cx);
      this.area.set_value("");
      this.save();
      if (this.tab) this.say(`Sent to ${label(to)}.`, false, cx);
      else this.dismiss();
    });
  }

  render() {
    const t = theme();
    const sendKey = mac() ? "⌘↩" : "Ctrl+Enter";
    const to = this.target();
    const text = this.area.value();
    const empty = !text.trim();
    const button = (id, name, primary, off, action) => h_flex().id(id).h(28).px(12).flex_none().items_center().rounded(7)
      .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
      .text_color(primary ? t.solid_foreground : t.foreground).text_size(12).font_medium()
      .opacity(off ? 0.45 : 1)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .when(!off, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click(action))
      .child(name);
    const status = this.note?.text ?? (to ? `To ${label(to)}` : this.tab ? "Pick an agent to send to" : "No agent in the focused pane");
    return v_flex().id("scratchpad").key_context(this.tab ? "Scratchpad" : "Scratchpad ScratchpadWindow").track_focus(this.handle)
      .size_full().p(12).gap(10).bg(t.popover).text_color(t.foreground)
      .child(h_flex().flex_none().items_center()
        .child(div().flex_1().text_size(13).font_semibold().child("Scratchpad"))
        .child(div().text_size(11).text_color(t.dim).child(this.tab ? `${sendKey} send` : `${sendKey} send · Esc close`)))
      .child(div().id("scratchpad-text").flex_1().min_h(0).p(8).rounded(8).border_1().border_color(this.typing ? t.accent : t.input).bg(t.background)
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .child(Textarea.new(this.area).size_full().font_family(settings().font_family).text_size(13).text_color(t.foreground)))
      .when(this.tab, (el) => el.child(h_flex().flex_none().flex_wrap().gap(6).children(agents().map((a) => {
        const on = a.address === to?.address;
        return h_flex().id(`scratchpad-to-${a.address}`).h(26).px(10).max_w(260).items_center().rounded(7).border_1()
          .border_color(on ? t.accent : t.input).text_color(on ? t.foreground : t.muted).text_size(12).cursor_pointer()
          .hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => { this.to = a.address; this.note = null; this.area.focus(); cx.notify(); })
          .child(div().min_w(0).truncate().child(`${a.space_name} › ${label(a)}`));
      }))))
      .child(h_flex().flex_none().gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(this.note?.error ? t.blocked : t.muted).child(status))
        .child(button("scratchpad-clear", "Clear", false, empty || this.sending, (_e, cx) => { this.area.set_value(""); this.changed(cx); this.area.focus(); }))
        .child(button("scratchpad-copy", "Copy", false, empty, (_e, cx) => { cx.write_to_clipboard(this.area.value()); this.say("Copied.", false, cx); }))
        .child(button("scratchpad-send", "Send", true, empty || !to || this.sending, (_e, cx) => this.send(cx))));
  }
}
