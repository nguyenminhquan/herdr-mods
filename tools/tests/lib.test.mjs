// The timestamp, time zone, JWT and generator logic, in plain Node.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readTime, relative, duration, fmtUtc, decodeJwt, encodeJwt, verifyJwt, validity, jsonLines, hmac, uuid4, randomString, stringBits, strength, CHAR_SETS, LENGTH, parseZones, searchZones, parseOffset, offsetText, zoneTime, zoneIso, compareOffset } from "../mods/tools/lib.js";

test("a number is read in the unit its size suggests", () => {
  const ms = 1700000000000;
  assert.deepEqual(readTime("1700000000"), { ms, how: "seconds" });
  assert.deepEqual(readTime(" 1700000000000 "), { ms, how: "milliseconds" });
  assert.deepEqual(readTime("1700000000000000"), { ms, how: "microseconds" });
  assert.deepEqual(readTime("1700000000000000000"), { ms, how: "nanoseconds" });
  assert.deepEqual(readTime("-86400"), { ms: -86400000, how: "seconds" });
});

test("dates are read with their zone, or as local without one", () => {
  assert.deepEqual(readTime("2023-11-14T22:13:20Z"), { ms: 1700000000000, how: "date with zone" });
  assert.deepEqual(readTime("2023-11-15T05:13:20+07:00"), { ms: 1700000000000, how: "date with zone" });
  assert.deepEqual(readTime("2024-01-02 15:04"), { ms: new Date(2024, 0, 2, 15, 4).getTime(), how: "local date" });
  assert.deepEqual(readTime("now", 5), { ms: 5, how: "now" });
  assert.equal(readTime("  "), null);
  assert.ok(readTime("not a date").error);
});

test("times are spelled out", () => {
  assert.equal(fmtUtc(new Date(1700000000000)), "Tue, 2023-11-14 22:13:20");
  assert.equal(duration(2 * 86400e3 + 3 * 3600e3 + 5000), "2 days 3 hours");
  assert.equal(relative(3600e3, 0), "in 1 hour");
  assert.equal(relative(0, 60e3), "1 minute ago");
  assert.equal(relative(500, 0), "now");
});

test("signatures match Node's own HMAC, long keys included", () => {
  for (const bits of [256, 384, 512])
    for (const key of ["k", "x".repeat(200)])
      assert.equal(
        Buffer.from(hmac(bits, Buffer.from(key), Buffer.from("data"))).toString("hex"),
        createHmac(`sha${bits}`, key).update("data").digest("hex"),
      );
});

test("a token signed here decodes and verifies, and only with its secret", () => {
  for (const alg of ["HS256", "HS384", "HS512"]) {
    const { token } = encodeJwt(JSON.stringify({ alg, typ: "JWT" }), '{"name":"Zoë","exp":10}', "secret", false);
    const jwt = decodeJwt(`Bearer ${token}`);
    assert.deepEqual(jwt.header, { alg, typ: "JWT" });
    assert.deepEqual(jwt.payload, { name: "Zoë", exp: 10 });
    assert.equal(verifyJwt(jwt, "secret", false).state, "ok");
    assert.equal(verifyJwt(jwt, "other", false).state, "bad");
    assert.equal(verifyJwt(jwt, "", false).state, "empty");
  }
});

test("a base64 secret signs as its bytes", () => {
  const { token } = encodeJwt('{"alg":"HS256"}', "{}", Buffer.from("secret").toString("base64"), true);
  assert.equal(verifyJwt(decodeJwt(token), "secret", false).state, "ok");
  assert.ok(encodeJwt('{"alg":"HS256"}', "{}", "%%%", true).error);
});

test("unsigned and unsupported tokens say so", () => {
  const { token } = encodeJwt('{"alg":"none"}', "{}", "", false);
  assert.equal(verifyJwt(decodeJwt(token), "", false).state, "none");
  assert.match(encodeJwt('{"alg":"RS256"}', "{}", "s", false).error, /Can only sign/);
  assert.equal(verifyJwt({ header: { alg: "RS256" }, parts: ["", "", ""] }, "s", false).state, "unsupported");
});

test("what isn't a JWT gets a reason", () => {
  assert.equal(decodeJwt(" "), null);
  assert.match(decodeJwt("a.b").error, /3 parts/);
  assert.match(decodeJwt("a.b.c.d.e").error, /encrypted/);
  assert.match(decodeJwt("!!.e30.x").error, /header/);
});

test("expiry and start are checked against now", () => {
  assert.equal(validity({ exp: 10 }, 5000).state, "ok");
  assert.equal(validity({ exp: 10 }, 10000).state, "expired");
  assert.equal(validity({ nbf: 10, exp: 20 }, 5000).state, "early");
  assert.equal(validity({}, 0).state, "none");
});

test("JSON is laid out a line per value, with notes on top-level fields only", () => {
  const lines = jsonLines({ exp: 1, in: { exp: 2 }, none: [] }, (key) => (key === "exp" ? "note" : null));
  assert.deepEqual(lines.map((l) => [l.depth, l.key, l.text, l.note ?? null]), [
    [0, null, "{", null], [1, "exp", "1", "note"], [1, "in", "{", null], [2, "exp", "2", null],
    [1, null, "}", null], [1, "none", "[]", null], [0, null, "}", null],
  ]);
});

const ALL = CHAR_SETS.map((s) => s.id);
const charsOf = (id) => CHAR_SETS.find((s) => s.id === id).chars;

test("a UUID is version 4, and each is new", () => {
  const made = Array.from({ length: 500 }, uuid4);
  for (const id of made) assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(new Set(made).size, made.length);
});

test("a password has its length, and some of every kind chosen and nothing else", () => {
  for (const sets of [ALL, ["digits"], ["lower", "symbols"]])
    for (const length of [LENGTH.min, 20, LENGTH.max])
      for (let i = 0; i < 100; i++) {
        const text = randomString({ length, sets, clear: false });
        assert.equal(text.length, length);
        for (const id of ALL) assert.equal([...text].some((c) => charsOf(id).includes(c)), sets.includes(id));
      }
  assert.throws(() => randomString({ length: 20, sets: [], clear: false }));
});

test("look-alikes are left out when asked", () => {
  for (let i = 0; i < 300; i++) assert.doesNotMatch(randomString({ length: 64, sets: ALL, clear: true }), /[0Oo1lI|]/);
});

test("no character is favored", () => {
  // 62 characters don't divide 256: a plain remainder would make the first 8 a quarter likelier.
  const seen = new Map();
  const rounds = 4000, length = 62;
  for (let i = 0; i < rounds; i++)
    for (const c of randomString({ length, sets: ["lower", "upper", "digits"], clear: false })) seen.set(c, (seen.get(c) ?? 0) + 1);
  assert.equal(seen.size, 62);
  // About 4000 each, give or take 63: 10% off is over six times that.
  for (const [c, n] of seen) assert.ok(Math.abs(n - rounds) < rounds * 0.1, `${c}: ${n}`);
});

test("strength follows length and the characters used", () => {
  assert.equal(Math.round(stringBits({ length: 10, sets: ["digits"], clear: false })), 33);
  assert.ok(stringBits({ length: 20, sets: ALL, clear: true }) < stringBits({ length: 20, sets: ALL, clear: false }));
  assert.deepEqual([40, 70, 128].map(strength), ["weak", "fair", "strong"]);
});

const ZONES = parseZones(
  ["# comment", "US\t+404251-0740023\tAmerica/New_York\tEastern (most areas)", "VN\t+1045+10640\tAsia/Ho_Chi_Minh",
    "US\t+340308-1181434\tAmerica/Los_Angeles\tPacific", "JP\t+353916+1394441\tAsia/Tokyo", "GB\t+513030-0000731\tEurope/London", ""].join("\n"),
  "# comment\nUS\tUnited States\nVN\tVietnam\nJP\tJapan\n",
);

test("zones are found by city, country, area or name, best match first", () => {
  const ids = (q) => searchZones(ZONES, q).map((z) => z.id);
  assert.deepEqual(ids("tok"), ["Asia/Tokyo"]);
  assert.deepEqual(ids("new york"), ["America/New_York"]);
  assert.deepEqual(ids("America/New_York"), ["America/New_York"]);
  assert.deepEqual(ids("vietnam"), ["Asia/Ho_Chi_Minh"]);
  assert.deepEqual(ids("Pacific"), ["America/Los_Angeles"]);
  assert.deepEqual(ids("utc"), ["UTC"]);
  assert.deepEqual(ids("united states"), ["America/Los_Angeles", "America/New_York"]);
  // A city that starts with it goes before a longer name that only holds it.
  assert.equal(ids("lo")[0], "America/Los_Angeles");
  // An exact country goes before a city that starts with it.
  const india = parseZones("US\t0\tAmerica/Indiana/Indianapolis\nIN\t0\tAsia/Kolkata", "US\tUnited States\nIN\tIndia");
  assert.deepEqual(searchZones(india, "india").map((z) => z.id), ["Asia/Kolkata", "America/Indiana/Indianapolis"]);
  assert.deepEqual(ids("  "), []);
  assert.deepEqual(ids("nowhere"), []);
  assert.equal(ZONES.find((z) => z.id === "Europe/London").country, "GB");
});

test("offsets are read and written, half hours included", () => {
  assert.equal(parseOffset("+0530"), 330);
  assert.equal(parseOffset("-0330"), -210);
  assert.equal(parseOffset("+0000"), 0);
  assert.equal(parseOffset("EST"), null);
  assert.equal(parseOffset(undefined), null);
  assert.deepEqual([330, -210, 0].map(offsetText), ["+05:30", "-03:30", "+00:00"]);
});

test("the time there follows its offset, over midnight too", () => {
  const ms = Date.parse("2026-12-31T16:41:22.900Z");
  assert.deepEqual(zoneTime(ms, -300), { date: "Thu, 2026-12-31", time: "11:41:22" });
  assert.deepEqual(zoneTime(ms, 540), { date: "Fri, 2027-01-01", time: "01:41:22" });
  assert.equal(zoneIso(ms, 540), "2027-01-01T01:41:22+09:00");
  assert.equal(Date.parse(zoneIso(ms, -210)), Math.floor(ms / 1e3) * 1e3);
});

test("the difference from here is spelled out", () => {
  assert.equal(compareOffset(-300, 420), "12 hours behind");
  assert.equal(compareOffset(540, 420), "2 hours ahead");
  assert.equal(compareOffset(330, 420), "1 hour 30 minutes behind");
  assert.equal(compareOffset(420, 420), "same time as here");
});
