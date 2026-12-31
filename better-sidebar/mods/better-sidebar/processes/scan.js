// Asks this Mac what is running. The logic on top is in model.js.
import { exec } from "herdr";
import { parsePs, parseTags, parseLsof } from "./model.js";

const ROWS = "LC_ALL=C /bin/ps -axww -o pid=,ppid=,rss=,pcpu=,etime=,lstart=,command=";
// A process's environment can hold secrets: awk lets only Claude's three tags out.
const TAGS = `/bin/ps -axwwE -o pid=,command= | /usr/bin/awk '
function tag(re, n) { return match($0, re) ? substr($0, RSTART + n, RLENGTH - n) : "-" }
{ s = tag("CLAUDE_CODE_SESSION_ID=[0-9a-f-]+", 23)
  if (s != "-") print $1, s, tag("CLAUDE_PID=[0-9]+", 11), tag("HC_TERMINAL_ID=[A-Za-z0-9]+", 15) }'`;
const MARK = "@@tags@@";

export async function readRows() {
  const r = await exec("/bin/sh", ["-c", ROWS]);
  if (r.code !== 0) throw new Error(r.stderr.trim() || `ps exited with ${r.code}`);
  return parsePs(r.stdout);
}

export async function readAll() {
  const r = await exec("/bin/sh", ["-c", `${ROWS} && echo '${MARK}' && ${TAGS}`]);
  const at = r.stdout.lastIndexOf(`\n${MARK}\n`);
  if (r.code !== 0 || at < 0) throw new Error(r.stderr.trim() || `ps exited with ${r.code}`);
  return {
    rows: parsePs(r.stdout.slice(0, at)),
    tags: parseTags(r.stdout.slice(at + MARK.length + 2)),
  };
}

// Listening ports and working folders. lsof exits 1 when it finds none, so its code says nothing.
export async function readDetails(pids) {
  if (!pids.length) return parseLsof("");
  const list = pids.join(",");
  const r = await exec("/bin/sh", [
    "-c",
    `/usr/sbin/lsof -nP -a -p ${list} -iTCP -sTCP:LISTEN -Fpn 2>/dev/null; /usr/sbin/lsof -a -p ${list} -d cwd -Fpn 2>/dev/null; true`,
  ]);
  return parseLsof(r.stdout);
}

export const signal = (name, pids) => exec("/bin/kill", [`-${name}`, ...pids.map(String)]);
