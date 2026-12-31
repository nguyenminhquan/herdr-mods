// Run: node --test ~/.config/herdr-app/mods/better-sidebar/processes/model.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePs, parseTags, parseLsof, build, killTargets, killPlan, chosen, survivors, label, hideKey, formatAge, formatMem, formatCpu } from "../mods/better-sidebar/processes/model.js";

const START = "Wed Dec 23 10:00:00 2026";
const proc = (pid, ppid, command, extra = {}) => ({
  pid, ppid, command, rss: 1024, cpu: 1, age: 60, start: START, id: `${pid}@${START}`, ...extra,
});
const tag = (session, terminal = null, claude = null) => ({ session, terminal, claude });
const pids = (nodes) => nodes.map((n) => n.pid);

test("parsePs reads every column and keeps the spaces in a command", () => {
  const [row] = parsePs("  123     1  20480   1.5 06-03:00:57 Thu Dec 17 15:46:01 2026     node a  b.js --x\n\n");
  assert.deepEqual(row, {
    pid: 123, ppid: 1, rss: 20480, cpu: 1.5, age: 6 * 86400 + 3 * 3600 + 57,
    start: "Thu Dec 17 15:46:01 2026", id: "123@Thu Dec 17 15:46:01 2026", command: "node a  b.js --x",
  });
});

test("parsePs reads short elapsed times and one-digit days", () => {
  const [row] = parsePs("9 1 10 0.0 02:05 Tue Dec  1 01:02:03 2026 zsh");
  assert.equal(row.age, 125);
  assert.equal(row.command, "zsh");
});

test("parseTags leaves a missing tag null", () => {
  const tags = parseTags("10 abc-1 77 t8k\n11 abc-1 - -\n");
  assert.deepEqual(tags.get(10), { session: "abc-1", claude: 77, terminal: "t8k" });
  assert.deepEqual(tags.get(11), { session: "abc-1", claude: null, terminal: null });
});

test("parseLsof gathers each process's ports once, in order", () => {
  const got = parseLsof("p10\nf5\nn*:5173\nf6\nn[::1]:3000\nf7\nn127.0.0.1:3000\np11\nf3\nn/Users/me/a b\n");
  assert.deepEqual(got.ports.get(10), [3000, 5173]);
  assert.equal(got.ports.has(11), false);
  assert.equal(got.folders.get(11), "/Users/me/a b");
});

test("a live Claude's processes are grouped under it, without Claude itself", () => {
  const rows = [proc(5, 1, "/bin/bash -lic claude"), proc(10, 5, "claude --resume"), proc(11, 10, "node vite"), proc(12, 11, "esbuild")];
  const { sessions, left } = build({ rows, tags: new Map([[11, tag("s1", "t1", 10)]]) });
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].pid, 10);
  assert.equal(sessions[0].terminal, "t1");
  assert.deepEqual(pids(sessions[0].roots), [11]);
  assert.deepEqual(pids(sessions[0].roots[0].children), [12]);
  assert.deepEqual(left, []);
});

test("a row totals its whole tree", () => {
  const rows = [proc(10, 1, "claude"), proc(11, 10, "npm", { rss: 100, cpu: 1 }), proc(12, 11, "node", { rss: 200, cpu: 2.5 })];
  const [root] = build({ rows, tags: new Map() }).sessions[0].roots;
  assert.deepEqual(root.total, { rss: 300, cpu: 3.5, count: 2 });
});

test("a Claude started by a Claude is one of its processes", () => {
  const rows = [proc(10, 1, "claude"), proc(20, 10, "claude -p review"), proc(21, 20, "git diff")];
  const { sessions } = build({ rows, tags: new Map() });
  assert.deepEqual(sessions.map((s) => s.pid), [10]);
  assert.deepEqual(pids(sessions[0].roots), [20]);
});

test("Claude's background daemon and terminal hosts aren't sessions, what they host is", () => {
  const rows = [
    proc(30, 1, "/Users/me/.local/bin/claude daemon run --first-version=2.1.355"),
    proc(31, 30, "claude bg-pty-host --bg-pty-host /tmp/x.sock 200 50 -- /v/2.1.355"),
    proc(32, 31, "/Users/me/.local/share/claude/versions/2.1.355 --session-id 1"),
    proc(33, 32, "node server.js"),
  ];
  const { sessions, left } = build({ rows, tags: new Map([[30, tag("s0")], [33, tag("s1")]]) });
  assert.deepEqual(sessions.map((s) => s.pid), [32]);
  assert.deepEqual(left, []);
});

test("a shell or folder that merely mentions claude isn't a Claude", () => {
  const rows = [proc(5, 1, "/bin/bash -lic x /bin/bash claude"), proc(6, 5, "vim /Users/me/.claude/CLAUDE.md")];
  assert.deepEqual(build({ rows, tags: new Map() }).sessions, []);
});

test("a tagged process whose parent is gone is left behind, with its children", () => {
  const rows = [proc(40, 1, "node --test"), proc(41, 40, "sleep 100"), proc(50, 1, "launchd-thing")];
  const { left, sessions } = build({ rows, tags: new Map([[40, tag("s9", "t88")]]) });
  assert.deepEqual(pids(left), [40]);
  assert.deepEqual(pids(left[0].children), [41]);
  assert.equal(left[0].terminal, "t88");
  assert.deepEqual(sessions, []);
});

test("an untagged process seen under Claude is still known once its parent is gone", () => {
  const before = build({ rows: [proc(10, 1, "claude"), proc(11, 10, "sleep 999")], tags: new Map() });
  const after = build({ rows: [proc(11, 1, "sleep 999")], tags: new Map(), known: before.known });
  assert.deepEqual(pids(after.left), [11]);
});

test("a reused pid isn't mistaken for the process seen before", () => {
  const before = build({ rows: [proc(10, 1, "claude"), proc(11, 10, "sleep 999")], tags: new Map() });
  const other = proc(11, 1, "Finder", { start: "x", id: "11@x" });
  const after = build({ rows: [other], tags: new Map(), known: before.known });
  assert.deepEqual(after.left, []);
  assert.deepEqual(after.known, {});
});

test("Herdr is never listed, and what runs in its terminals isn't left behind", () => {
  const core = "/Users/me/.local/share/herdr-core/active/Herdr Core.app/Contents/MacOS/herdr-core hold";
  const rows = [proc(60, 1, core), proc(61, 60, "/bin/zsh"), proc(62, 1, "/Applications/Herdr.app/Contents/MacOS/Herdr"), proc(63, 62, "x")];
  const tags = new Map([60, 61, 62, 63].map((p) => [p, tag("s1")]));
  assert.deepEqual(build({ rows, tags }).left, []);
});

test("killTargets is the process and everything under it", () => {
  const rows = [proc(10, 1, "claude"), proc(11, 10, "npm"), proc(12, 11, "node"), proc(13, 12, "esbuild"), proc(14, 10, "other")];
  assert.deepEqual(killTargets(rows, 11, START), [11, 12, 13]);
});

test("killTargets refuses a pid that now belongs to another process", () => {
  assert.deepEqual(killTargets([proc(11, 10, "npm")], 11, "Mon Jan  1 00:00:00 2026"), []);
  assert.deepEqual(killTargets([], 11, START), []);
});

test("killTargets refuses launchd, and Herdr anywhere in the tree", () => {
  assert.deepEqual(killTargets([proc(1, 0, "/sbin/launchd")], 1, START), []);
  const rows = [proc(11, 1, "sh start.sh"), proc(12, 11, "/Users/me/.local/bin/herdr-core connect")];
  assert.deepEqual(killTargets(rows, 11, START), []);
});

test("label shows the command inside Claude's shell wrapper", () => {
  const cmd = `/bin/bash -c source /Users/me/.claude/shell-snapshots/snapshot-bash-a.sh 2>/dev/null || true && { \\builtin unalias -- 'which'; } && eval 'echo '"'"'hi'"'"'; npm run dev' < /dev/null && pwd -P >| /tmp/claude-1-cwd`;
  assert.equal(label(cmd), "echo 'hi'; npm run dev");
});

test("label names a script rather than its interpreter", () => {
  assert.equal(label("node /Users/me/.npm/_npx/5e/node_modules/.bin/gitnexus mcp"), "gitnexus mcp");
  assert.equal(label("/opt/x/Python.app/Contents/MacOS/Python tools/verify.py --ticket 1"), "verify.py --ticket 1");
  assert.equal(label("/Users/me/.nvm/bin/node --test --max-old=1"), "node --test --max-old=1");
});

test("label keeps an app's name whole when its path has spaces", () => {
  assert.equal(label("/Applications/My App.app/Contents/MacOS/My App --flag"), "My App --flag");
  assert.equal(label("/Applications/Docker.app/Contents/MacOS/com.docker.backend"), "com.docker.backend");
});

test("label is one line", () => {
  assert.equal(label("claude -p Fix\\012\\012this\nnow"), "claude -p Fix this now");
});

test("hideKey covers every run of a program, but not all of an interpreter", () => {
  assert.equal(hideKey("node /a/.bin/gitnexus mcp"), hideKey("node /b/.bin/gitnexus mcp --x"));
  assert.notEqual(hideKey("node --test a"), hideKey("node --inspect b"));
});

test("ages and sizes read short", () => {
  assert.deepEqual([5, 125, 7300, 530000].map(formatAge), ["5s", "2m", "2h", "6d"]);
  assert.deepEqual([500, 20480, 3 * 1048576].map(formatMem), ["1 MB", "20 MB", "3.0 GB"]);
});

test("a Claude that Claude started and left running is left behind", () => {
  const rows = [proc(20, 1, "claude -p review"), proc(21, 20, "node x.js")];
  const { sessions, left } = build({ rows, tags: new Map([[20, tag("s1")], [21, tag("s2")]]) });
  assert.deepEqual(sessions, []);
  assert.deepEqual(pids(left), [20]);
  assert.deepEqual(pids(left[0].children), [21]);
});

test("a leftover system shell, whose tags macOS hides, is found by what it runs", () => {
  const rows = [proc(70, 1, "/bin/bash -c x"), proc(71, 70, "node dev.js")];
  const { left } = build({ rows, tags: new Map([[71, tag("s1", "t3")]]) });
  assert.deepEqual(pids(left), [70]);
  assert.equal(left[0].terminal, "t3");
});

test("a session inside a leftover app is listed once, as a session", () => {
  const rows = [proc(80, 1, "/Applications/Code.app/Contents/MacOS/Code"), proc(81, 80, "claude"), proc(82, 81, "node x.js")];
  const { sessions, left } = build({ rows, tags: new Map([80, 81, 82].map((p) => [p, tag("s1")])) });
  assert.deepEqual(pids(sessions[0].roots), [82]);
  assert.deepEqual(pids(left), [80]);
  assert.deepEqual(left[0].children, []);
});

test("label shows git's own command, not the settings Claude passes it", () => {
  const git = `/usr/bin/git -c a.b=f() { git --git-dir="$1" x; }; f -c gc.auto=0 --literal-pathspecs -c core.hooksPath=/dev/null cat-file --batch`;
  assert.equal(label(git), "git cat-file --batch");
  assert.equal(label("git --no-optional-locks -c core.fsmonitor=false status -z"), "git status -z");
  assert.equal(label("git push origin main"), "git push origin main");
});

test("label looks inside the shell Claude watches a program with", () => {
  const watch = `/bin/sh -c exec 3<&0; "$@" & watcher=$!; (read -r _ <&3; kill 0) & stopper=$!; wait $watcher; kill $stopper sh `;
  assert.equal(label(`${watch}/usr/bin/git -c gc.auto=0 status -z`), "git status -z");
});

test("label names an app inside another app", () => {
  assert.equal(label("/Applications/Docker.app/Contents/MacOS/Docker Desktop.app/Contents/MacOS/Docker Desktop --tray"), "Docker Desktop --tray");
});

test("a session Claude's daemon hosts is marked as in the background", () => {
  const rows = [
    proc(31, 1, "claude bg-pty-host --bg-pty-host /tmp/x.sock"), proc(32, 31, "claude --resume"), proc(33, 32, "node a.js"),
    proc(10, 1, "claude"), proc(11, 10, "node b.js"),
  ];
  const { sessions } = build({ rows, tags: new Map() });
  assert.deepEqual(sessions.map((s) => [s.pid, s.background]), [[32, true], [10, false]]);
});

test("survivors are the same processes still running, not zombies or reused pids", () => {
  const ids = [11, 12, 13, 14].map((p) => `${p}@${START}`);
  const rows = [proc(11, 1, "node"), proc(12, 1, "<defunct>"), proc(13, 1, "Finder", { id: "13@later" })];
  assert.deepEqual(survivors(rows, ids).map((r) => r.pid), [11]);
});

test("killPlan ends every chosen tree, naming each process once", () => {
  const rows = [proc(10, 1, "claude"), proc(11, 10, "npm"), proc(12, 11, "node"), proc(13, 10, "vite"), proc(14, 10, "other")];
  const plan = killPlan(rows, [11, 12, 13].map((pid) => ({ pid, start: START })));
  assert.deepEqual(plan, { pids: [11, 12, 13], gone: 0, kept: 0 });
});

test("killPlan skips what has ended and what Herdr runs under, and ends the rest", () => {
  const rows = [proc(11, 1, "npm"), proc(20, 1, "sh x"), proc(21, 20, "/Users/me/.local/bin/herdr-core hold")];
  const plan = killPlan(rows, [11, 20, 99].map((pid) => ({ pid, start: START })));
  assert.deepEqual(plan, { pids: [11], gone: 1, kept: 1 });
});

test("chosen finds ticked rows at any depth, leaving out those under another ticked row", () => {
  const rows = [proc(10, 1, "claude"), proc(11, 10, "npm"), proc(12, 11, "node"), proc(13, 10, "sh"), proc(14, 13, "vite")];
  const { roots } = build({ rows, tags: new Map() }).sessions[0];
  const ids = new Set([11, 12, 14, 99].map((p) => `${p}@${START}`));
  assert.deepEqual(pids(chosen(roots, ids)), [11, 14]);
});

test("CPU keeps a decimal only while it's small", () => {
  assert.deepEqual([0, 0.04, 0.4, 0.96, 3.4, 331.87].map(formatCpu), ["0%", "0%", "0.4%", "1%", "3%", "332%"]);
});
