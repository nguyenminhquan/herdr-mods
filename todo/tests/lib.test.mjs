// Reading what was typed, and naming links.
import { test } from "node:test";
import assert from "node:assert/strict";
import { GROUPS, dropSpot, groupOf, inGroup, moveItem, nextGroup, parseEntry, normalizeUrl, siteColor, siteName, urlLabel, slackDeepLink, slackTeam } from "../mods/todo/lib.js";

test("a link alone makes an item named from it", () => {
  const url = "https://github.com/acme/web-shop/pull/12/files";
  assert.deepEqual(parseEntry(`  ${url} `), [{ text: "web-shop PR #12", url }]);
  assert.deepEqual(parseEntry("example.com/how-to-bake"), [{ text: "How to bake", url: "https://example.com/how-to-bake" }]);
  assert.deepEqual(parseEntry("www.example.com"), [{ text: "example.com", url: "https://www.example.com" }]);
});

test("text without a link stays text", () => {
  for (const text of ["buy milk", "read notes.md", "notes.md", "e.g. this", "and/or", "v1.2.3", "docs/readme.md", "call 10:30"])
    assert.deepEqual(parseEntry(text), [{ text, url: "" }]);
  assert.deepEqual(parseEntry("   "), []);
});

test("a link within text becomes its link, without the sentence's punctuation", () => {
  const one = (raw) => parseEntry(raw)[0];
  assert.deepEqual(one("review https://a.com/x today"), { text: "review today", url: "https://a.com/x" });
  assert.deepEqual(one("review this: https://a.com/x."), { text: "review this", url: "https://a.com/x" });
  assert.deepEqual(one("read it (https://a.com/x), then reply"), { text: "read it, then reply", url: "https://a.com/x" });
  assert.deepEqual(one("see https://en.wikipedia.org/wiki/Rust_(language)"), { text: "see", url: "https://en.wikipedia.org/wiki/Rust_(language)" });
  assert.deepEqual(one("merge https://a.com/x after https://b.com/y"), { text: "merge after https://b.com/y", url: "https://a.com/x" });
  assert.deepEqual(one("[Release notes](https://a.com/r)"), { text: "Release notes", url: "https://a.com/r" });
});

test("several links alone make one item each, without repeats", () => {
  assert.deepEqual(parseEntry("https://a.com/one\nhttps://b.com/two, https://a.com/one").map((i) => i.text), ["One", "Two"]);
});

test("links are named from their address", () => {
  const names = {
    "https://github.com/acme/web-shop": "acme/web-shop",
    "https://github.com/acme/web-shop/issues/7#issuecomment-1": "web-shop #7",
    "https://github.com/acme/web-shop/commit/0123456789abcdef0123456789abcdef01234567": "web-shop 0123456",
    "https://github.com/acme/web-shop/blob/main/src/cart.js#L10": "web-shop: cart.js",
    "https://github.com/acme/web-shop/releases/tag/v2.1": "web-shop v2.1",
    "https://bitbucket.org/acme/web-shop/pull-requests/34/diff": "web-shop PR #34",
    "https://gitlab.com/acme/tools/web-shop/-/merge_requests/5": "web-shop MR !5",
    "https://acme.atlassian.net/browse/SHOP-123": "SHOP-123",
    "https://acme.atlassian.net/jira/software/projects/SHOP/boards/1?selectedIssue=SHOP-9": "SHOP-9",
    "https://jira.acme.dev/browse/SHOP-4": "SHOP-4",
    "https://acme.atlassian.net/wiki/spaces/ENG/pages/123456/Release+checklist": "Release checklist",
    "https://linear.app/acme/issue/WEB-12/fix-the-cart": "WEB-12 Fix the cart",
    "https://acme.slack.com/archives/C0123456": "Slack channel",
    "https://docs.google.com/spreadsheets/d/1AbCdEf/edit#gid=0": "Google Sheet",
    "https://www.figma.com/design/AbC123/Cart-page?node-id=1": "Cart page",
    "https://www.notion.so/acme/Team-plan-0123456789abcdef0123456789abcdef": "Team plan",
    "https://www.youtube.com/watch?v=abc": "YouTube video",
    "https://stackoverflow.com/questions/11227809/why-is-it-faster": "Why is it faster",
    "https://docs.python.org/3/library/asyncio-task.html": "Asyncio task",
    "https://shop.example.com/orders/12345": "Orders 12345",
    "https://example.com/u/3f2b8c1e-aaaa-bbbb-cccc-0123456789ab": "U 3f2b8c1e…",
    "https://example.com/?a=1": "example.com",
    "https://example.com/caf%C3%A9-menu": "Café menu",
    "https://example.com/100%": "100%",
    "https://app.example.com/#/reports/monthly-sales": "Monthly sales",
    "http://localhost:3000/login": "Login",
  };
  for (const [url, name] of Object.entries(names)) assert.equal(urlLabel(url), name, url);
  assert.match(urlLabel("https://acme.slack.com/archives/C0123456/p1767000000123456"), /^Slack message, [A-Z][a-z]{2} \d+ \d\d:\d\d$/);
});

test("a site has a short name, or its host", () => {
  const site = { "https://github.com/a/b": "GitHub", "https://acme.atlassian.net/wiki/x": "Confluence", "https://acme.atlassian.net/browse/A-1": "Jira",
    "https://docs.google.com/document/d/1": "Google Docs", "https://www.example.com:8080/x": "example.com:8080", "https://notgithub.com/x": "notgithub.com", "mailto:a@example.com": "a@example.com" };
  for (const [url, name] of Object.entries(site)) if (!url.startsWith("mailto")) assert.equal(siteName(url), name, url);
});

test("groups have a color each, and links only colors no group has", () => {
  const groups = GROUPS.map((g) => g.color);
  assert.equal(new Set(groups).size, GROUPS.length);
  const sites = ["github.com/a/b", "gitlab.com/a/b", "bitbucket.org/a/b", "acme.atlassian.net/browse/A-1", "acme.atlassian.net/wiki/x", "linear.app/a", "acme.slack.com/archives/C1",
    "figma.com/design/a", "youtu.be/a", "stackoverflow.com/q", "drive.google.com/a", ...["document", "spreadsheets", "presentation"].map((k) => `docs.google.com/${k}/d/1`)];
  for (const site of sites) {
    const color = siteColor(`https://${site}`);
    assert.match(color, /^ansi[1-6]$/, site);
    assert.ok(!groups.includes(color), site);
  }
  for (const url of ["https://example.com/x", "https://notion.so/x", "", "nothing"]) assert.equal(siteColor(url), null);
});

test("an address typed without its scheme gets https", () => {
  assert.deepEqual(["example.com/x", " https://a.com ", "mailto:a@b.c", ""].map(normalizeUrl), ["https://example.com/x", "https://a.com", "mailto:a@b.c", ""]);
});

test("Slack links open in the app when the workspace is known", async () => {
  const state = JSON.stringify({ workspaces: { T1: { id: "T1", domain: "Acme" } } });
  const teamOf = async (domain) => slackTeam(state, domain);
  assert.equal(await slackDeepLink("https://acme.slack.com/archives/C01/p1700000000123456?thread_ts=1699999999.000100&cid=C01", teamOf),
    "slack://channel?team=T1&id=C01&message=1700000000.123456&thread_ts=1699999999.000100");
  assert.equal(await slackDeepLink("https://app.slack.com/client/T9/C02", teamOf), "slack://channel?team=T9&id=C02");
  assert.equal(await slackDeepLink("https://other.slack.com/archives/C01", teamOf), null);
  assert.equal(await slackDeepLink("https://acme.slack.com/archives/C01&x=$(id)", teamOf), null);
  assert.equal(await slackDeepLink("https://slack.com.evil.example/archives/C01", teamOf), null);
  assert.equal(slackTeam("not json", "acme"), null);
});

const LIST = [
  { id: "a", group: "today" }, { id: "b", group: "week" }, { id: "c", group: "today", done: true },
  { id: "d", group: "today" }, { id: "e" }, { id: "f", group: "gone" },
];
const ids = (list, group) => inGroup(list, group).map((i) => i.id).join("");

test("items are in their group, done ones last, and older ones are for later", () => {
  assert.deepEqual(GROUPS.map((g) => ids(LIST, g.id)), ["adc", "b", "ef"]);
  assert.deepEqual(GROUPS.map((g) => nextGroup({ group: g.id }).id), ["week", "later", "today"]);
  assert.equal(nextGroup({}).id, "today");
});

test("an item moves to a group's end, or before another item", () => {
  const move = (...args) => GROUPS.map((g) => ids(moveItem(LIST, ...args), g.id));
  assert.deepEqual(move("a", "week"), ["dc", "ba", "ef"]);
  assert.deepEqual(move("b", "today", "d"), ["abdc", "", "ef"]);
  assert.deepEqual(move("d", "today", "a"), ["dac", "b", "ef"]);
  assert.deepEqual(move("f", "later", "e"), ["adc", "b", "fe"]);
  // Before itself, or an item that's gone: nothing is lost.
  assert.equal(moveItem(LIST, "a", "week", "a"), LIST);
  assert.equal(moveItem(LIST, "x", "week"), LIST);
  assert.equal(moveItem(LIST, "a", "week", "x").length, LIST.length);
});

// Drawn as the panel does: a heading of 30 for each group, then 20 for each item, or for "Nothing here".
function drawn(list) {
  const boxes = new Map();
  let y = 0;
  for (const g of GROUPS) {
    const top = y, mine = inGroup(list, g.id);
    y += 30;
    for (const i of mine) { boxes.set(i.id, { top: y, bottom: y + 20 }); y += 20; }
    if (!mine.length) y += 20;
    boxes.set(g.id, { top, bottom: y });
  }
  return { boxes, end: y };
}
const at = (list, id, y) => dropSpot(list, id, y, drawn(list).boxes);

test("a dragged item lands between the items it is held over", () => {
  // today: a 30-50, d 50-70, c (done) 70-90; week: heading 90-120, b 120-140; later: heading 140-170, e, f
  assert.deepEqual(at(LIST, "b", 35), { group: "today", before: "a", after: null });
  assert.deepEqual(at(LIST, "b", 45), { group: "today", before: "d", after: null });
  assert.deepEqual(at(LIST, "a", 100), { group: "week", before: "b", after: null });
  assert.deepEqual(at(LIST, "a", 135), { group: "week", before: null, after: "b" });
});

test("done items stay last: an open one lands above them, a done one below the open ones", () => {
  assert.deepEqual(at(LIST, "b", 88), { group: "today", before: null, after: "d" });
  assert.deepEqual(at(LIST, "c", 125), { group: "week", before: null, after: "b" });
  const list = [{ id: "x", group: "today", done: true }, { id: "y", group: "week" }];
  assert.deepEqual(at(list, "y", 45), { group: "today", before: null, after: null });
});

test("where it already is, nothing would move", () => {
  for (const y of [30, 45, 59]) assert.equal(at(LIST, "a", y), null, String(y));
  for (const y of [45, 65, 88]) assert.equal(at(LIST, "d", y), null, String(y));
  assert.equal(at(LIST, "b", 130), null);
  assert.equal(dropSpot(LIST, "x", 50, drawn(LIST).boxes), null);
  assert.equal(dropSpot(LIST, "a", 50, new Map()), null);
});

test("an empty group can be dropped on, and past the end is the last group", () => {
  const list = [{ id: "a", group: "today" }, { id: "b", group: "today" }];
  assert.deepEqual(at(list, "a", 80), { group: "week", before: null, after: null });
  assert.deepEqual(at(list, "a", 999), { group: "later", before: null, after: null });
});

test("from anywhere to anywhere, it ends up at its line and nothing else changes order", () => {
  for (const { id } of LIST) {
    const { boxes, end } = drawn(LIST);
    for (let y = 0; y < end; y += 3) {
      const spot = dropSpot(LIST, id, y, boxes);
      if (!spot) continue;
      const after = moveItem(LIST, id, spot.group, spot.before), group = inGroup(after, spot.group).map((i) => i.id), me = group.indexOf(id);
      if (spot.before) assert.equal(group[me + 1], spot.before, `${id} at ${y}`);
      else if (spot.after) assert.equal(group[me - 1], spot.after, `${id} at ${y}`);
      const others = (list) => GROUPS.map((g) => inGroup(list, g.id).map((i) => i.id).filter((i) => i !== id).join(""));
      assert.deepEqual(others(after), others(LIST));
      assert.notDeepEqual(GROUPS.map((g) => ids(after, g.id)), GROUPS.map((g) => ids(LIST, g.id)), `${id} at ${y} moves`);
    }
  }
});
