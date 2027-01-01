// Paths, settings and shell scripts for Notes: no Herdr imports, so Node can test them.

export const EXT = /\.(md|markdown|txt)$/i;

// A relative path inside the notes folder: no absolute paths, no "..".
export const clean = (rel) => rel.split(/[\\/]+/).map((s) => s.trim()).filter((s) => s && s !== "." && s !== "..").join("/");
export const leaf = (rel) => rel.split("/").pop();
export const title = (rel) => leaf(rel).replace(EXT, "");
export const parent = (rel) => (rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "");
export const join = (dir, name) => (dir ? `${dir}/${name}` : name);
export const inside = (path, dir) => path === dir || path.startsWith(dir + "/");

// The folder at the top that a path is in, or null. `isDir`: the path is a folder itself.
export function topFolder(path, isDir = false) {
  const cut = path.indexOf("/");
  return cut >= 0 ? path.slice(0, cut) : isDir ? path : null;
}

// A theme color for each top-level folder, shared by all that is in it. It comes from the
// name, so it stays when others come and go, unless one before it in the alphabet has it:
// then the next free one. Up to six folders all differ.
export function folderColors(names) {
  const colors = new Map();
  let free = [];
  for (const name of [...new Set(names)].sort()) {
    if (!free.length) free = [1, 2, 3, 4, 5, 6];
    let sum = 0;
    for (const c of name) sum = (sum * 31 + c.codePointAt(0)) % 9973;
    let color = 1 + (sum % 6);
    while (!free.includes(color)) color = (color % 6) + 1;
    free = free.filter((c) => c !== color);
    colors.set(name, `ansi${color}`);
  }
  return colors;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// "5m ago", then "Dec 28", then "Dec 28, 2025". Herdr's JavaScript has no date formats of its own.
export function ago(ms, now = Date.now()) {
  const s = (now - ms) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 172800) return "yesterday";
  const d = new Date(ms), year = d.getFullYear();
  return `${MONTHS[d.getMonth()]} ${d.getDate()}${year === new Date(now).getFullYear() ? "" : `, ${year}`}`;
}

// Editor settings (shared "notes.editor"): mode "builtin" (Herdr's editor) or "app".
// Older ones may say "nvim", which is gone: those get Herdr's editor.
export function editorFrom(saved) {
  const app = typeof saved?.app === "string" && saved.app ? saved.app : "code -r {folder} -g {file}";
  return { mode: saved?.mode === "app" ? "app" : "builtin", app, autosave: saved?.autosave === true };
}

// A shell line for a command template: {file} and {folder} become "$1" and "$2"; no {file}: it goes last.
export const template = (command) =>
  command.includes("{file}")
    ? command.replaceAll("{file}", '"$1"').replaceAll("{folder}", '"$2"')
    : `${command.replaceAll("{folder}", '"$2"')} "$1"`;

// Lists every folder (empty ones too), then every note with its time, skipping hidden ones.
export function listScript(mac) {
  const stat = mac ? "stat -f '%m%t%N' \"$@\"" : "stat -c '%Y\t%n' \"$@\"";
  return `cd "$1" || exit 1
find . -mindepth 1 -name '.*' -prune -o -type d -print
echo "--notes--"
find . -mindepth 1 -name '.*' -prune -o -type f \\( -iname '*.md' -o -iname '*.markdown' -o -iname '*.txt' \\) -exec sh -c '${stat.replace(/'/g, "'\\''")}' stat {} +`;
}

export function readList(text) {
  const [dirs, notes = ""] = text.split("--notes--\n");
  const rel = (p) => p.replace(/^\.\//, "");
  return {
    folders: dirs.split("\n").filter(Boolean).map(rel),
    notes: notes.split("\n").filter(Boolean).map((line) => {
      const tab = line.indexOf("\t");
      const path = rel(line.slice(tab + 1));
      return { path, mtime: Number(line.slice(0, tab)) * 1000, name: title(path), dir: parent(path) };
    }),
  };
}

// Moves $1 to the desktop's trash (freedesktop.org's layout), so file managers can restore
// it. $2 is its path as the record wants it. The record is made first, and never over one
// that exists: that is what reserves the name.
export const TRASH = `t="\${XDG_DATA_HOME:-$HOME/.local/share}/Trash"
mkdir -p "$t/files" "$t/info" || exit 1
base="\${1##*/}"; name="$base"; n=1
set -C
until { printf '[Trash Info]\\nPath=%s\\nDeletionDate=%s\\n' "$2" "$(date +%Y-%m-%dT%H:%M:%S)" > "$t/info/$name.trashinfo"; } 2>/dev/null; do
  n=$((n + 1)); [ "$n" -gt 1000 ] && { echo "The trash can't be written" >&2; exit 1; }
  name="$base.$n"
done
if [ -e "$t/files/$name" ] || ! mv "$1" "$t/files/$name"; then rm -f "$t/info/$name.trashinfo"; exit 1; fi`;

export const trashPath = (abs) => abs.split("/").map(encodeURIComponent).join("/");
