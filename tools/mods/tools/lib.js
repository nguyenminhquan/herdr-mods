// Pure helpers for the tools: no herdr or gpui imports, so Node can test them.
import { Buffer } from "buffer";
import { createHash, randomBytes, randomUUID } from "crypto";

const pad = (n, w = 2) => String(Math.abs(n)).padStart(w, "0");
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// "+07:00" for the machine's zone at that moment.
export function offsetLabel(d) {
  const off = -d.getTimezoneOffset();
  return `${off < 0 ? "-" : "+"}${pad(Math.floor(Math.abs(off) / 60))}:${pad(Math.abs(off) % 60)}`;
}

function stamp(y, mo, day, wd, h, mi, s, ms) {
  const frac = ms ? `.${pad(ms, 3)}` : "";
  return `${DAYS[wd]}, ${y}-${pad(mo + 1)}-${pad(day)} ${pad(h)}:${pad(mi)}:${pad(s)}${frac}`;
}

export const fmtLocal = (d) =>
  stamp(d.getFullYear(), d.getMonth(), d.getDate(), d.getDay(), d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds());

export const fmtUtc = (d) =>
  stamp(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCDay(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds());

const UNITS = [
  ["year", 365 * 86400e3],
  ["month", 30 * 86400e3],
  ["day", 86400e3],
  ["hour", 3600e3],
  ["minute", 60e3],
  ["second", 1e3],
];

// The two largest units: "2 days 3 hours".
export function duration(ms) {
  ms = Math.abs(ms);
  const out = [];
  for (const [name, size] of UNITS) {
    const n = Math.floor(ms / size);
    if (n > 0 || out.length) {
      if (n > 0) out.push(`${n} ${name}${n === 1 ? "" : "s"}`);
      ms -= n * size;
      if (out.length === 2 || (out.length && n === 0)) break;
    }
  }
  return out.join(" ") || "0 seconds";
}

export function relative(ms, now = Date.now()) {
  const diff = ms - now;
  if (Math.abs(diff) < 1000) return "now";
  return diff > 0 ? `in ${duration(diff)}` : `${duration(diff)} ago`;
}

// A timestamp in any unit, a date, or "now" → { ms, how } or { error }.
// Number sizes follow epochconverter.com: up to 11 digits seconds, then
// milliseconds, microseconds, nanoseconds.
export function readTime(text, now = Date.now()) {
  const s = text.trim();
  if (!s) return null;
  if (/^now$/i.test(s)) return { ms: now, how: "now" };
  if (/^[-+]?\d+(\.\d+)?$/.test(s)) {
    const n = Number(s), a = Math.abs(n);
    if (a < 1e11) return { ms: n * 1e3, how: "seconds" };
    if (a < 1e14) return { ms: n, how: "milliseconds" };
    if (a < 1e17) return { ms: n / 1e3, how: "microseconds" };
    return { ms: n / 1e6, how: "nanoseconds" };
  }
  const ms = Date.parse(s);
  if (Number.isNaN(ms) || Math.abs(ms) > 8.64e15) return { error: "Not a timestamp or a date I can read" };
  const zoned = /(z|gmt|utc|[+-]\d\d:?\d\d)\s*$/i.test(s);
  return { ms, how: zoned ? "date with zone" : "local date" };
}

// ---- Time zones ----

// The system's zone.tab and iso3166.tab → [{ id, country, note }], with UTC first.
export function parseZones(zoneTab, countryTab) {
  const rows = (text) => (text ?? "").split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.split("\t"));
  const countries = new Map(rows(countryTab).map(([code, name]) => [code, name]));
  const zones = rows(zoneTab)
    .filter((r) => r[2])
    .map(([code, , id, note]) => ({ id, country: countries.get(code) ?? code, note: note ?? "" }));
  return [{ id: "UTC", country: "", note: "Coordinated Universal Time" }, ...zones.sort((a, b) => (a.id < b.id ? -1 : 1))];
}

// Zones holding every word typed: a city or country of just that name first, then
// cities and countries that start with it.
export function searchZones(zones, text) {
  const plain = (s) => s.toLowerCase().replace(/[_/]/g, " ");
  const query = plain(text).trim().replace(/\s+/g, " ");
  if (!query) return [];
  const words = query.split(" ");
  const rank = (z) => {
    const city = plain(z.id.split("/").pop()), country = plain(z.country);
    return city === query || country === query ? 0 : city.startsWith(query) ? 1 : country.startsWith(query) ? 2 : 3;
  };
  return zones
    .filter((z) => { const all = plain(`${z.id} ${z.country} ${z.note}`); return words.every((w) => all.includes(w)); })
    .map((z, i) => ({ z, i, r: rank(z) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map(({ z }) => z);
}

// "-0530" → -330 minutes; null when it isn't one.
export function parseOffset(text) {
  const m = /^([-+])(\d\d)(\d\d)$/.exec(text ?? "");
  return m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : null;
}

export const offsetText = (min) => `${min < 0 ? "-" : "+"}${pad(Math.floor(Math.abs(min) / 60))}:${pad(Math.abs(min) % 60)}`;

// The clock there: the UTC fields of a moment shifted by the offset.
export function zoneTime(ms, offset) {
  const [day, date, time] = fmtUtc(new Date(Math.floor(ms / 1e3) * 1e3 + offset * 60e3)).split(" ");
  return { date: `${day} ${date}`, time };
}

export function zoneIso(ms, offset) {
  const { date, time } = zoneTime(ms, offset);
  return `${date.split(" ")[1]}T${time}${offsetText(offset)}`;
}

export function compareOffset(there, here) {
  const diff = there - here;
  if (!diff) return "same time as here";
  return `${duration(diff * 60e3)} ${diff > 0 ? "ahead" : "behind"}`;
}

// ---- Generate ----

export const uuid4 = () => randomUUID();

export const LENGTH = { min: 8, max: 128 };

export const CHAR_SETS = [
  { id: "lower", name: "a–z", chars: "abcdefghijklmnopqrstuvwxyz" },
  { id: "upper", name: "A–Z", chars: "ABCDEFGHIJKLMNOPQRSTUVWXYZ" },
  { id: "digits", name: "0–9", chars: "0123456789" },
  { id: "symbols", name: "!@#", chars: "!@#$%^&*()-_=+[]{};:,.?/|~" },
];

// The chosen sets' characters; `clear` leaves out the ones that look alike.
const pools = ({ sets, clear }) =>
  CHAR_SETS.filter((s) => sets.includes(s.id)).map((s) => (clear ? s.chars.replace(/[0Oo1lI|]/g, "") : s.chars));

// `length` characters, each equally likely. A byte past the last full round of the
// alphabet is thrown away: a plain remainder would favor its first characters.
function pick(alphabet, length) {
  const limit = 256 - (256 % alphabet.length);
  let out = "";
  while (out.length < length)
    for (const b of randomBytes(length * 2)) if (b < limit && out.length < length) out += alphabet[b % alphabet.length];
  return out;
}

// At least one character of every chosen set: many sites insist. A string without
// one is made again whole, so no position is special.
export function randomString(options) {
  const from = pools(options);
  if (!from.length) throw new Error("Choose at least one kind of character");
  const alphabet = from.join("");
  for (;;) {
    const text = pick(alphabet, options.length);
    if (from.every((chars) => [...text].some((c) => chars.includes(c)))) return text;
  }
}

export const stringBits = (options) => options.length * Math.log2(pools(options).join("").length);

export const strength = (bits) => (bits < 60 ? "weak" : bits < 80 ? "fair" : "strong");

// ---- JWT ----

export function b64urlBytes(part) {
  if (!/^[A-Za-z0-9_-]*={0,2}$/.test(part)) throw new Error("not base64url");
  let b = part.replace(/=+$/, "").replace(/-/g, "+").replace(/_/g, "/");
  if (b.length % 4 === 1) throw new Error("bad base64url length");
  while (b.length % 4) b += "=";
  return Buffer.from(b, "base64");
}

const b64urlText = (part) => b64urlBytes(part).toString("utf8");

const HASH = { 256: ["sha256", 64], 384: ["sha384", 128], 512: ["sha512", 128] };

export function hmac(bits, key, data) {
  const [name, block] = HASH[bits];
  if (key.length > block) key = createHash(name).update(key).digest();
  const k = new Uint8Array(block);
  k.set(key);
  const ipad = k.map((b) => b ^ 0x36), opad = k.map((b) => b ^ 0x5c);
  const inner = createHash(name).update(ipad).update(data).digest();
  return createHash(name).update(opad).update(inner).digest();
}

function equal(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

// → { header, payload, payloadText, parts, error }
export function decodeJwt(text) {
  const token = text.trim().replace(/^bearer\s+/i, "").replace(/\s+/g, "");
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length === 5) return { error: "This is an encrypted token (JWE): its payload can't be read without the key." };
  if (parts.length !== 3) return { error: `A JWT has 3 parts separated by dots; this has ${parts.length}.` };
  const out = { parts };
  try {
    out.header = JSON.parse(b64urlText(parts[0]));
  } catch (e) {
    return { error: `The header isn't base64url JSON (${e.message}).` };
  }
  try {
    out.payloadText = b64urlText(parts[1]);
  } catch (e) {
    return { ...out, error: `The payload isn't base64url (${e.message}).` };
  }
  try {
    out.payload = JSON.parse(out.payloadText);
  } catch {
    out.payload = undefined;
  }
  return out;
}

export const HS_ALGS = ["HS256", "HS384", "HS512"];

const b64url = (bytes) => Buffer.from(bytes).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");

// The secret as key bytes; throws on bad base64.
function secretKey(secret, secretIsBase64) {
  return secretIsBase64 ? b64urlBytes(secret.trim().replace(/\+/g, "-").replace(/\//g, "_")) : Buffer.from(secret, "utf8");
}

// Header and payload as JSON text → { token, parts } or { error }.
// Signs HS256/384/512 with the secret; alg "none" makes an unsigned token.
export function encodeJwt(headerText, payloadText, secret, secretIsBase64) {
  let header, payload;
  try {
    header = JSON.parse(headerText);
  } catch (e) {
    return { error: `Header isn't valid JSON: ${e.message}` };
  }
  if (!header || typeof header !== "object" || Array.isArray(header)) return { error: "Header must be a JSON object" };
  try {
    payload = JSON.parse(payloadText);
  } catch (e) {
    return { error: `Payload isn't valid JSON: ${e.message}` };
  }
  const alg = String(header.alg ?? "");
  const m = /^HS(256|384|512)$/.exec(alg);
  if (!m && !/^none$/i.test(alg)) return { error: `Can only sign HS256/384/512 or none, not ${alg || "a missing alg"}` };
  const parts = [b64url(Buffer.from(JSON.stringify(header), "utf8")), b64url(Buffer.from(JSON.stringify(payload), "utf8")), ""];
  if (m) {
    if (!secret) return { error: `Enter a secret to sign ${alg}`, parts };
    let key;
    try {
      key = secretKey(secret, secretIsBase64);
    } catch {
      return { error: "The secret isn't valid base64", parts };
    }
    parts[2] = b64url(hmac(Number(m[1]), key, Buffer.from(`${parts[0]}.${parts[1]}`, "utf8")));
  }
  return { token: parts.join("."), parts };
}

// → { state: "ok" | "bad" | "none" | "unsupported" | "empty", text }
export function verifyJwt(jwt, secret, secretIsBase64) {
  const alg = String(jwt.header?.alg ?? "");
  if (/^none$/i.test(alg)) return { state: "none", text: jwt.parts[2] ? "alg is none but a signature is present" : "Unsigned (alg: none)" };
  const m = /^HS(256|384|512)$/.exec(alg);
  if (!m) return { state: "unsupported", text: `${alg || "No alg"}: only HS256/384/512 can be verified here` };
  if (!secret) return { state: "empty", text: `Enter the secret to verify ${alg}` };
  let key;
  try {
    key = secretKey(secret, secretIsBase64);
  } catch {
    return { state: "bad", text: "The secret isn't valid base64" };
  }
  let sig;
  try {
    sig = b64urlBytes(jwt.parts[2]);
  } catch {
    return { state: "bad", text: "The signature isn't base64url" };
  }
  const want = hmac(Number(m[1]), key, Buffer.from(`${jwt.parts[0]}.${jwt.parts[1]}`, "utf8"));
  return equal(want, sig) ? { state: "ok", text: "Signature verified" } : { state: "bad", text: "Invalid signature" };
}

export const TIME_CLAIMS = ["exp", "nbf", "iat", "auth_time", "updated_at"];

// exp / nbf against now → { state: "ok" | "expired" | "early" | "none", text }
export function validity(payload, now = Date.now()) {
  if (!payload || typeof payload !== "object") return { state: "none", text: "" };
  const { exp, nbf } = payload;
  if (typeof nbf === "number" && nbf * 1e3 > now) return { state: "early", text: `Not valid yet: starts ${relative(nbf * 1e3, now)}` };
  if (typeof exp !== "number") return { state: "none", text: "No expiry" };
  return exp * 1e3 <= now
    ? { state: "expired", text: `Expired ${relative(exp * 1e3, now)}` }
    : { state: "ok", text: `Expires ${relative(exp * 1e3, now)}` };
}

// Pretty JSON as lines: { depth, key, text, kind, comma, note? } for coloring.
export function jsonLines(value, noteFor = () => null) {
  const lines = [];
  const walk = (v, depth, key, comma, top) => {
    const note = top ? noteFor(key, v) : null;
    if (v && typeof v === "object") {
      const arr = Array.isArray(v), entries = arr ? v.map((x, i) => [null, x]) : Object.entries(v);
      const [open, close] = arr ? ["[", "]"] : ["{", "}"];
      if (!entries.length) return lines.push({ depth, key, text: open + close, kind: "punct", comma });
      lines.push({ depth, key, text: open, kind: "punct" });
      entries.forEach(([k, x], i) => walk(x, depth + 1, k, i < entries.length - 1, depth === 0 && !arr));
      return lines.push({ depth, key: null, text: close, kind: "punct", comma });
    }
    const kind = typeof v === "string" ? "string" : typeof v === "number" ? "number" : "literal";
    lines.push({ depth, key, text: JSON.stringify(v), kind, comma, note });
  };
  walk(value, 0, null, false, false);
  return lines;
}
