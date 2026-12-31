// The timestamp and JWT logic, in plain Node.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readTime, relative, duration, fmtUtc, decodeJwt, encodeJwt, verifyJwt, validity, jsonLines, hmac } from "../mods/tools/lib.js";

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
