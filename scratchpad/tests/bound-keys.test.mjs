// Keys a mod binds come back after Herdr has dropped them.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { keepBound } from "../mods/scratchpad/bound-keys.js";

// Herdr, as far as keys go: it looks at keys.json every half second and, when it was
// saved, forgets every key a mod bound.
async function run({ edits, until }) {
  const herdr = { now: 0, file: "a", read: "a", bound: false, binds: 0, missing: 0 };
  const stop = Symbol();
  const sleep = async (ms) => {
    for (let end = herdr.now + ms; herdr.now < end; ) {
      herdr.now += 100;
      if (edits[herdr.now]) herdr.file = edits[herdr.now];
      if (herdr.now % 500 === 0 && herdr.read !== herdr.file) { herdr.read = herdr.file; herdr.bound = false; }
      if (!herdr.bound) herdr.missing += 100;
      if (herdr.now >= until) throw stop;
    }
  };
  await keepBound({ bind: () => { herdr.bound = true; herdr.binds++; }, read: async () => herdr.file, sleep }).catch((e) => { if (e !== stop) throw e; });
  return herdr;
}

test("they are bound at the start, once while nothing changes", async () => {
  const { bound, binds, missing } = await run({ edits: {}, until: 60000 });
  assert.deepEqual({ bound, binds, missing }, { bound: true, binds: 1, missing: 0 });
});

test("they come back within seconds of a saved keys.json, whenever it is saved", async () => {
  for (let at = 1000; at < 3000; at += 100) {
    const { bound, missing } = await run({ edits: { [at]: "b" }, until: 10000 });
    assert.ok(bound, `saved at ${at}`);
    assert.ok(missing <= 3000, `saved at ${at}: gone for ${missing} ms`);
  }
});

test("a save right after another is seen too", async () => {
  for (let gap = 100; gap < 4000; gap += 100) {
    const { bound } = await run({ edits: { 2000: "b", [2000 + gap]: "c" }, until: 15000 });
    assert.ok(bound, `saved again after ${gap}`);
  }
});

test("every mod that binds keys has the same copy of this", () => {
  const read = (mod) => fs.readFileSync(new URL(`../../${mod}/mods/${mod}/bound-keys.js`, import.meta.url), "utf8");
  for (const mod of ["tools", "notes", "todo"]) assert.equal(read(mod), read("scratchpad"), mod);
});
