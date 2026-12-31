// Which processes Claude started, worked out from two `ps` listings. No Herdr imports,
// so plain Node can test it (model.test.mjs).
//
// A running Claude's processes are the ones under it in the process tree. Once a parent
// exits, macOS hands its children to launchd (pid 1) and the tree forgets where they came
// from; what's left is the session id Claude puts in their environment. System programs
// such as /bin/bash hide theirs, so `known` remembers the ones seen under a Claude.

// ── Reading ps and lsof ───────────────────────────────────────────────────────

const ROW = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+([\d.]+)\s+(?:(\d+)-)?([\d:]+)\s+(\S+\s+\S+\s+\d+\s+[\d:]+\s+\d+)\s+(.*)$/;

// ps -o pid=,ppid=,rss=,pcpu=,etime=,lstart=,command=
export function parsePs(text) {
  const rows = [];
  for (const line of text.split("\n")) {
    const m = ROW.exec(line);
    if (!m) continue;
    const clock = m[6].split(":").reduce((sum, part) => sum * 60 + Number(part), 0);
    rows.push({
      pid: Number(m[1]),
      ppid: Number(m[2]),
      rss: Number(m[3]),
      cpu: Number(m[4]),
      age: Number(m[5] ?? 0) * 86400 + clock,
      start: m[7],
      // A pid is reused; with its start time it names one process.
      id: `${m[1]}@${m[7]}`,
      command: m[8],
    });
  }
  return rows;
}

// Lines of "pid session claude-pid terminal", "-" for a missing one.
export function parseTags(text) {
  const tags = new Map();
  for (const line of text.split("\n")) {
    const [pid, session, claude, terminal] = line.trim().split(/\s+/);
    if (!terminal) continue;
    const value = (s) => (s === "-" ? null : s);
    tags.set(Number(pid), {
      session: value(session),
      claude: value(claude) && Number(claude),
      terminal: value(terminal),
    });
  }
  return tags;
}

// lsof -Fpn: listening ports and working folders by pid.
export function parseLsof(text) {
  const ports = new Map();
  const folders = new Map();
  let pid = null;
  for (const line of text.split("\n")) {
    const value = line.slice(1);
    if (line[0] === "p") pid = Number(value);
    else if (line[0] !== "n") continue;
    else if (value.startsWith("/")) folders.set(pid, value);
    else {
      const port = Number(/:(\d+)$/.exec(value)?.[1]);
      if (port && !ports.get(pid)?.includes(port))
        ports.set(pid, [...(ports.get(pid) ?? []), port].sort((a, b) => a - b));
    }
  }
  return { ports, folders };
}

// ── What a command is ─────────────────────────────────────────────────────────

const base = (path) => path.slice(path.lastIndexOf("/") + 1);

// The program and the rest of its command line. An app's path may have spaces.
function split(command) {
  const app = /^\/(?:(?! [-/]).)*\/([^/]+)\.app\/Contents\/MacOS\//.exec(command);
  if (app) {
    const tail = command.slice(app[0].length);
    const name = tail === app[1] || tail.startsWith(`${app[1]} `) ? app[1] : tail.split(" ")[0];
    return { path: app[0] + name, name, rest: tail.slice(name.length).trim() };
  }
  const path = command.split(" ")[0];
  return { path, name: base(path), rest: command.slice(path.length).trim() };
}

const SHELL = /^-?(ba|z|da|fi)?sh$/;
const INTERPRETER = /^(node|bun|deno|python[\d.]*|ruby|php[\d.]*|perl)$/i;
const isHerdr = (p) => ["herdr-core", "Herdr", "herdr"].includes(p.name);
const isClaude = (p) => p.name === "claude" || /\/claude\/versions\/[\d.]+$/.test(p.path);
// Claude's own daemon and the hosts of its background terminals.
const isHost = (p) => isClaude(p) && /^(daemon run|(--)?bg-pty-host)\b/.test(p.rest);

const oneLine = (s) => s.replace(/\\01[125]|\s/g, " ").replace(/ {2,}/g, " ").trim();

// Claude runs a command as: bash -c source <snapshot> && … && eval '<command>' < /dev/null && …
function unwrap(command) {
  if (!command.includes("/shell-snapshots/")) return null;
  const m = /&& eval '(.*)' (?:\\)?< ?\/dev\/null/s.exec(command) ?? /&& eval '(.*)'/s.exec(command);
  return m ? m[1].replaceAll(`'"'"'`, "'") : null;
}

// What a row says: the command, without the paths and wrapping around it.
export function label(command) {
  const inner = unwrap(command);
  if (inner) return oneLine(inner);
  const watched = / kill \$stopper sh (.*)$/s.exec(command);
  if (watched) return label(watched[1]);
  const { name, rest } = split(command);
  // Its command comes after the last `-c setting=value` and any other option before it.
  if (name === "git") return oneLine(`git ${rest.replace(/^.*-c \S+=\S* /s, "").replace(/^(--\S+ +)+(?=\S)/, "")}`);
  const script = INTERPRETER.test(name) && /^([^-\s]\S*)(.*)$/s.exec(rest);
  return oneLine(script ? base(script[1]) + script[2] : `${name} ${rest}`);
}

// What hiding a row hides: its program or script. Without a script, an interpreter
// or shell says too little, so that one command.
export function hideKey(command) {
  const text = label(command);
  const { name, rest } = split(command);
  const vague = SHELL.test(name) || (INTERPRETER.test(name) && !/^[^-\s]/.test(rest));
  return vague ? text : text.split(" ")[0];
}

// ── Whose process is it ───────────────────────────────────────────────────────

// → sessions: running Claudes, each { pid, id, terminal, background, roots }
//   left: processes that outlived what started them
//   known: hand it to the next call
// A node is a row with its children, its terminal if known, and its tree's total.
export function build({ rows, tags, known = {} }) {
  const info = new Map(rows.map((r) => [r.pid, { ...split(r.command), row: r }]));
  const owned = (r) => tags.get(r.pid)?.session || known[r.id];
  const terminalOf = (r) => tags.get(r.pid)?.terminal ?? known[r.id]?.terminal ?? null;

  // Itself and up, as far as launchd or Herdr. `herdr`: it runs inside Herdr.
  const lineOf = (row) => {
    const line = [];
    for (let r = row; r && r.pid > 1 && !line.includes(r); r = info.get(r.ppid)?.row) {
      if (isHerdr(info.get(r.pid))) return { line, herdr: true };
      line.push(r);
    }
    return { line, herdr: false };
  };
  const orphaned = (r) => r.ppid <= 1;

  const sessions = new Map();
  const leftRoots = new Set();
  const homes = new Map(); // pid → the session's pid, or "left"
  const loose = []; // [row, the top of its line], under no Claude
  for (const row of rows) {
    const { line, herdr } = lineOf(row);
    // The outermost Claude, unless Claude started that one too and left it running.
    const claude = line.findLast((r) => {
      const p = info.get(r.pid);
      return isClaude(p) && !isHost(p) && !(orphaned(r) && owned(r));
    });
    if (claude) {
      if (!sessions.has(claude.pid))
        sessions.set(claude.pid, {
          pid: claude.pid,
          id: claude.id,
          terminal: null,
          background: line.some((r) => isHost(info.get(r.pid))),
          roots: [],
        });
      if (claude !== row) homes.set(row.pid, claude.pid);
      continue;
    }
    const top = line.at(-1);
    if (herdr || !top || !orphaned(top) || isHost(info.get(top.pid))) continue;
    loose.push([row, top]);
    // A shell hides where it came from: what it runs can still say.
    if (owned(top) || (owned(row) && SHELL.test(info.get(top.pid).name))) leftRoots.add(top.pid);
  }
  for (const [row, top] of loose) if (leftRoots.has(top.pid)) homes.set(row.pid, "left");

  const nodes = new Map();
  for (const row of rows)
    if (homes.has(row.pid))
      nodes.set(row.pid, { ...row, terminal: terminalOf(row), children: [] });
  const left = [];
  for (const node of nodes.values()) {
    const home = homes.get(node.pid);
    const parent = nodes.get(node.ppid);
    if (leftRoots.has(node.pid)) left.push(node);
    else if (parent && homes.get(parent.pid) === home) parent.children.push(node);
    else if (home !== "left") sessions.get(home).roots.push(node);
  }

  const settle = (node) => {
    node.total = { rss: node.rss, cpu: node.cpu, count: 1 };
    for (const child of node.children) {
      settle(child);
      node.total.rss += child.total.rss;
      node.total.cpu += child.total.cpu;
      node.total.count += child.total.count;
      node.terminal ??= child.terminal;
    }
  };
  left.forEach(settle);
  for (const s of sessions.values()) {
    s.roots.forEach(settle);
    s.terminal = s.roots.find((r) => r.terminal)?.terminal ?? null;
  }
  const next = {};
  for (const node of nodes.values()) {
    if (tags.get(node.pid)?.session) continue;
    next[node.id] = { terminal: sessions.get(homes.get(node.pid))?.terminal ?? node.terminal };
  }
  return {
    sessions: [...sessions.values()].filter((s) => s.roots.length),
    left,
    known: next,
  };
}

// ── Ending one ────────────────────────────────────────────────────────────────

// The pids to signal to end a process and everything under it, from a fresh listing.
// Empty when it's gone, when its pid is another process now, or when Herdr is in there.
export function killTargets(rows, pid, start) {
  const root = rows.find((r) => r.pid === pid && r.start === start);
  if (!root || pid <= 1) return [];
  const tree = [root];
  for (let i = 0; i < tree.length; i++)
    tree.push(...rows.filter((r) => r.ppid === tree[i].pid && !tree.includes(r)));
  return tree.some((r) => isHerdr(split(r.command))) ? [] : tree.map((r) => r.pid);
}

// The same for several, each { pid, start }: the pids to signal, and how many of the chosen
// had ended or were kept because Herdr is in there.
export function killPlan(rows, items) {
  const pids = new Set();
  let gone = 0;
  let kept = 0;
  for (const { pid, start } of items) {
    const targets = killTargets(rows, pid, start);
    for (const target of targets) pids.add(target);
    if (targets.length) continue;
    if (rows.some((r) => r.pid === pid && r.start === start)) kept += 1;
    else gone += 1;
  }
  return { pids: [...pids], gone, kept };
}

// The ticked nodes, without those under another ticked one: its tree takes them along.
export function chosen(nodes, ids) {
  return nodes.flatMap((n) => (ids.has(n.id) ? [n] : chosen(n.children, ids)));
}

// Of the processes with these ids, the ones still running.
export function survivors(rows, ids) {
  return rows.filter((r) => ids.includes(r.id) && !r.command.includes("<defunct>"));
}

// ── Short numbers ─────────────────────────────────────────────────────────────

export function formatAge(seconds) {
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  return `${Math.floor(seconds / 86400)}d`;
}

export function formatMem(kb) {
  const mb = kb / 1024;
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.max(1, Math.round(mb))} MB`;
}

// Of one core, as ps counts it: a busy tree can pass 100%.
export function formatCpu(percent) {
  const tenths = Math.round(percent * 10) / 10;
  return `${tenths < 1 ? tenths : Math.round(percent)}%`;
}
