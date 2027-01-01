// JWT, after jwt.io. Decode: paste a token, see its header and payload with
// times spelled out, its expiry, and check an HS256/384/512 signature.
// Encode: write the header and payload as JSON and sign them with a secret.
// The secret is shared by both modes. Tokens and secrets stay in memory only;
// nothing is saved or sent anywhere.
import { div } from "gpui-kit";
import { h_flex, v_flex, InputState, Input, TextareaState, Textarea } from "gpui-base";
import { decodeJwt, verifyJwt, encodeJwt, validity, jsonLines, TIME_CLAIMS, HS_ALGS, fmtLocal, relative } from "./lib.js";
import { card, copy, iconButton, inputFrame, textButton, pill, mono, paste, wash } from "./ui.js";

const MODES = [
  { id: "decode", name: "Decode" },
  { id: "encode", name: "Encode" },
];

// The three parts of a token, as jwt.io colors them: in the token and on their cards.
const PART = { header: "ansi1", payload: "ansi5", signature: "ansi6" };

const pretty = (v) => JSON.stringify(v, null, 2);

export class JwtTool {
  constructor() {
    this.mode = "decode";

    this.token = TextareaState.new({ placeholder: "Paste a JWT (a leading \"Bearer \" is fine)", rows: 5 });
    this.token.set_soft_wrap(true);
    this.token.on("change", (_e, cx) => { this.decode(); cx.notify(); });
    this.jwt = null;

    const now = Math.floor(Date.now() / 1e3);
    this.header = TextareaState.new({ value: pretty({ alg: "HS256", typ: "JWT" }) });
    this.header.set_auto_grow(3, 10);
    this.header.on("change", (_e, cx) => cx.notify());
    this.payload = TextareaState.new({ value: pretty({ sub: "1234567890", name: "John Doe", iat: now, exp: now + 3600 }) });
    this.payload.set_auto_grow(6, 30);
    this.payload.on("change", (_e, cx) => cx.notify());

    this.secret = InputState.new({ placeholder: "Secret" });
    this.secret.set_masked(true);
    this.secret.on("change", (_e, cx) => cx.notify());
    this.masked = true;
    this.base64 = false;
  }

  focus() {
    (this.mode === "encode" ? this.payload : this.token).focus();
  }

  decode() {
    this.jwt = decodeJwt(this.token.value());
  }

  set(text, cx) {
    this.token.set_value(text);
    this.decode();
    cx.notify();
  }

  setMode(mode, cx) {
    this.mode = mode;
    this.focus();
    cx.notify();
  }

  // Decoded header and payload into the encoder, to change and sign again.
  edit(j, cx) {
    this.header.set_value(pretty(j.header));
    this.payload.set_value(j.payload === undefined ? j.payloadText : pretty(j.payload));
    this.setMode("encode", cx);
  }

  // The encoded token into the decoder.
  inspect(token, cx) {
    this.set(token, cx);
    this.setMode("decode", cx);
  }

  // Change one field of a JSON textarea, if it holds an object.
  patch(state, fn, cx) {
    let v;
    try { v = JSON.parse(state.value()); } catch { return; }
    if (!v || typeof v !== "object" || Array.isArray(v)) return;
    fn(v);
    state.set_value(pretty(v));
    cx.notify();
  }

  parsedAlg() {
    try { return String(JSON.parse(this.header.value())?.alg ?? ""); } catch { return null; }
  }

  render(t) {
    const tabs = h_flex()
      .mx(8)
      .mt(8)
      .gap(4)
      .flex_none()
      .children(
        MODES.map((m) => {
          const on = m.id === this.mode;
          return div()
            .id(`jwt-mode-${m.id}`)
            .h(24)
            .px(12)
            .flex()
            .items_center()
            .rounded(12)
            .cursor_pointer()
            .text_size(12)
            .border_1()
            .when(on, (el) => el.border_color(wash(t.ansi5, "66")).bg(wash(t.ansi5)).text_color(t.foreground))
            .when(!on, (el) => el.border_color(t.border).text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)))
            .on_click((_e, cx) => this.setMode(m.id, cx))
            .child(m.name);
        }),
      );
    const body = this.mode === "encode" ? this.encoder(t) : this.decoder(t);
    return v_flex().pb(8).child(tabs).children(body);
  }

  // ---- decode ----

  decoder(t) {
    const j = this.jwt;
    const canEdit = j && j.header && !j.error;
    const out = [
      card(t, "Token", [
        ...(canEdit ? [iconButton(t, "jwt-edit", "pencil", "Edit and re-sign in Encode", (cx) => this.edit(j, cx))] : []),
        iconButton(t, "jwt-paste", "clipboard", "Paste", (cx) => this.set(paste(cx).trim(), cx)),
        iconButton(t, "jwt-clear", "x", "Clear", (cx) => this.set("", cx)),
      ]).child(div().p(8).child(this.area(t, this.token))),
    ];
    if (!j) return out;
    if (j.error && !j.header) return [...out, this.message(t, j.error)];
    const now = Date.now();
    out.push(this.status(t, j, now));
    out.push(this.json(t, "Header", j.header, "jwt-header", now));
    if (j.error) out.push(this.message(t, j.error));
    else if (j.payload === undefined)
      out.push(
        card(t, "Payload (not JSON)", iconButton(t, "jwt-copy-payload", "copy", "Copy", (cx) => copy(cx, j.payloadText)), t[PART.payload])
          .child(div().p(10).text_size(12).font_family(mono()).text_color(t.foreground).child(j.payloadText)),
      );
    else out.push(this.json(t, "Payload", j.payload, "jwt-payload", now));
    if (j.parts) out.push(this.signature(t, j));
    return out;
  }

  area(t, state) {
    return Textarea.new(state).w_full().font_family(mono()).text_size(12).text_color(t.foreground);
  }

  message(t, text, color = t.ansi1) {
    return div().mx(8).mt(8).px(10).py(8).rounded(8).border_1().border_color(color).text_size(12).text_color(color).child(text);
  }

  status(t, j, now) {
    const v = validity(j.payload, now);
    const color = { ok: t.ansi2, expired: t.ansi1, early: t.ansi3, none: t.dim }[v.state];
    return h_flex()
      .mx(8)
      .mt(8)
      .gap(6)
      .flex_wrap()
      .when(Boolean(j.header?.alg), (el) => el.child(pill(t, String(j.header.alg))))
      .when(Boolean(j.header?.typ), (el) => el.child(pill(t, String(j.header.typ))))
      .when(Boolean(v.text), (el) => el.child(pill(t, v.text, color)));
  }

  json(t, title, value, id, now) {
    const note = (key, v) =>
      TIME_CLAIMS.includes(key) && typeof v === "number" ? `${fmtLocal(new Date(v * 1e3))} · ${relative(v * 1e3, now)}` : null;
    const color = { key: t.ansi4, string: t.ansi2, number: t.ansi3, literal: t.ansi5, punct: t.muted };
    const lines = jsonLines(value, note).map((l, i) =>
      h_flex()
        .id(`${id}-l${i}`)
        .pl(10 + l.depth * 16)
        .pr(10)
        .items_start()
        .when(Boolean(l.note), (el) => el.tooltip(l.note))
        .when(l.key !== null && l.key !== undefined, (el) =>
          el.child(div().flex_none().text_color(color.key).child(JSON.stringify(l.key))).child(div().flex_none().text_color(color.punct).pr(6).child(":")),
        )
        .child(div().min_w(0).text_color(color[l.kind]).child(l.text + (l.comma ? "," : "")))
        .when(Boolean(l.note), (el) => el.child(div().flex_1().min_w(0).pl(8).text_color(t.dim).truncate().child(`// ${l.note}`))),
    );
    return card(t, title, iconButton(t, `${id}-copy`, "copy", `Copy ${title.toLowerCase()} JSON`, (cx) => copy(cx, pretty(value), `${title} JSON`)), t[PART[title.toLowerCase()]])
      .child(v_flex().py(8).text_size(12).font_family(mono()).children(lines));
  }

  secretRow(t) {
    return h_flex()
      .p(8)
      .pb(0)
      .gap(6)
      .items_center()
      .child(inputFrame(t, Input.new(this.secret), "key"))
      .child(
        iconButton(t, "jwt-mask", this.masked ? "eye" : "eye-off", this.masked ? "Show secret" : "Hide secret", (cx) => {
          this.masked = !this.masked;
          this.secret.set_masked(this.masked);
          cx.notify();
        }),
      )
      .child(
        textButton(t, "jwt-b64", this.base64 ? "base64 ✓" : "base64", (cx) => {
          this.base64 = !this.base64;
          cx.notify();
        }),
      );
  }

  signature(t, j) {
    const r = verifyJwt(j, this.secret.value(), this.base64);
    const color = { ok: t.ansi2, bad: t.ansi1, none: t.ansi3, unsupported: t.dim, empty: t.dim }[r.state];
    const hs = HS_ALGS.includes(String(j.header?.alg ?? ""));
    return card(t, "Signature", iconButton(t, "jwt-copy-sig", "copy", "Copy signature", (cx) => copy(cx, j.parts[2])), t[PART.signature])
      .when(hs, (el) => el.child(this.secretRow(t)))
      .child(h_flex().px(10).py(8).gap(6).items_center().child(pill(t, r.text, color)));
  }

  // ---- encode ----

  encoder(t) {
    const alg = this.parsedAlg();
    const algChip = (a) => {
      const on = alg === a;
      return div()
        .id(`jwt-alg-${a}`)
        .h(22)
        .px(8)
        .flex()
        .items_center()
        .rounded(5)
        .cursor_pointer()
        .text_size(11.5)
        .font_family(mono())
        .when(on, (el) => el.bg(wash(t[PART.header])).text_color(t.foreground))
        .when(!on, (el) => el.text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)))
        .on_click((_e, cx) => this.patch(this.header, (h) => { h.alg = a; }, cx))
        .child(a);
    };
    const now = () => Math.floor(Date.now() / 1e3);
    const exp = (secs) => (cx) => this.patch(this.payload, (p) => { p.exp = now() + secs; }, cx);
    const format = (cx) => { this.patch(this.header, () => {}, cx); this.patch(this.payload, () => {}, cx); };

    const header = card(t, "Header", h_flex().gap(2).children([...HS_ALGS, "none"].map(algChip)), t[PART.header])
      .child(div().p(8).child(this.area(t, this.header)));
    const payload = card(t, "Payload", iconButton(t, "jwt-format", "braces", "Format JSON", format), t[PART.payload])
      .child(div().p(8).pb(0).child(this.area(t, this.payload)))
      .child(
        h_flex()
          .p(8)
          .gap(6)
          .flex_wrap()
          .child(textButton(t, "jwt-iat-now", "iat = now", (cx) => this.patch(this.payload, (p) => { p.iat = now(); }, cx)))
          .child(textButton(t, "jwt-exp-1h", "exp +1h", exp(3600)))
          .child(textButton(t, "jwt-exp-1d", "exp +1d", exp(86400)))
          .child(textButton(t, "jwt-exp-7d", "exp +7d", exp(7 * 86400))),
      );
    const out = [header, payload];
    if (HS_ALGS.includes(alg)) out.push(card(t, "Secret", null, t[PART.signature]).child(this.secretRow(t)).child(div().h(8)));

    const r = encodeJwt(this.header.value(), this.payload.value(), this.secret.value(), this.base64);
    if (r.error) {
      out.push(this.message(t, r.error, r.parts ? t.ansi3 : t.ansi1));
      return out;
    }
    const part = (text, color) => div().text_color(color).child(text);
    out.push(
      card(t, "Encoded token", [
        iconButton(t, "jwt-inspect", "search", "Open in Decode", (cx) => this.inspect(r.token, cx)),
        iconButton(t, "jwt-copy-token", "copy", "Copy token", (cx) => copy(cx, r.token, "JWT")),
      ]).child(
        v_flex()
          .id("jwt-encoded")
          .p(10)
          .gap(2)
          .text_size(12)
          .font_family(mono())
          .cursor_pointer()
          .tooltip("Click to copy")
          .on_click((_e, cx) => copy(cx, r.token, "JWT"))
          .child(part(`${r.parts[0]}.`, t[PART.header]))
          .child(part(`${r.parts[1]}.`, t[PART.payload]))
          .when(Boolean(r.parts[2]), (el) => el.child(part(r.parts[2], t[PART.signature]))),
      ),
    );
    return out;
  }
}
