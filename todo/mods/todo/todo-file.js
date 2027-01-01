// The list as Markdown: a heading for each group, and a checkbox line for each item. Agents
// and people change the file too, so a change here touches only the lines it is about.
// No Herdr imports, so plain Node can test it.
import { GROUPS, groupOf, parseEntry } from "./lib.js";

const HEADING = /^#{1,6}\s+(.*?)[\s#]*$/;
const ITEM = /^([-*+]\s+\[)([ xX])(\]\s+)(\S.*)$/;
const INDENTED = /^[ \t]+\S/;
// A whole item that is one link: [name](address), or [name](<address>).
const LINK = /^\[((?:\\.|[^\\\]])*)\]\((?:<([^<>]*)>|([^\s()<>]*(?:\([^\s()<>]*\)[^\s()<>]*)*))\)$/;

// What an item's line says → its text and link.
function readContent(raw) {
  const link = LINK.exec(raw);
  if (link) return { text: link[1].replace(/\\([\\[\]])/g, "$1"), url: link[2] ?? link[3] };
  // A name that only looks like a link has a backslash before it.
  if (/^\\+\[/.test(raw)) return { text: raw.slice(1), url: "" };
  const made = parseEntry(raw);
  return made.length === 1 && made[0].url ? made[0] : { text: raw, url: "" };
}

function writeContent({ text, url }) {
  const line = text.trim().replace(/\s*[\r\n]+\s*/g, " ");
  if (!url) return LINK.test(line) || /^\\+\[/.test(line) ? `\\${line}` : line;
  const address = url.trim().replace(/[\r\n]+/g, "").replace(/</g, "%3C").replace(/>/g, "%3E");
  return `[${line.replace(/[\\[\]]/g, "\\$&")}](${/[\s()]/.test(address) ? `<${address}>` : address})`;
}

const newLine = (item) => `- [${item.done ? "x" : " "}] ${writeContent(item)}`;

// The file's lines, where each group's heading is, and each item with its lines: from
// `start` up to `end`, with the indented ones below it. `under` is the group whose heading
// it is under; an item under any other heading shows in Later, and has none.
function scan(text) {
  const lines = text.split(/\r?\n/), headings = new Map(), blocks = [], seen = new Map();
  let under = null;
  for (let at = 0; at < lines.length; at++) {
    const heading = HEADING.exec(lines[at]);
    if (heading) {
      under = GROUPS.find((g) => g.name.toLowerCase() === heading[1].toLowerCase())?.id ?? null;
      if (under && !headings.has(under)) headings.set(under, at);
      continue;
    }
    const line = ITEM.exec(lines[at]);
    if (!line) continue;
    const read = readContent(line[4].trim());
    // Its id comes from what it says, so a tick or a move keeps it. Repeats are counted.
    const says = `${read.text}|${read.url}`, nth = (seen.get(says) ?? 0) + 1;
    seen.set(says, nth);
    const start = at;
    while (INDENTED.test(lines[at + 1] ?? "")) at++;
    blocks.push({ start, end: at + 1, under, item: { id: `${nth}|${says}`, ...read, done: line[2] !== " ", group: under ?? "later" } });
  }
  return { lines, headings, blocks, join: () => lines.join(text.includes("\r\n") ? "\r\n" : "\n") };
}

// The block of an item. Of two that say the same, one can take the other's id when that is
// gone, so with `alike`, how many there were, it is only found while there are as many.
function find(doc, id, alike = null) {
  const block = doc.blocks.find((b) => b.item.id === id);
  const same = (b) => b.item.text === block.item.text && b.item.url === block.item.url;
  return block && (alike === null || doc.blocks.filter(same).length === alike) ? block : null;
}

// Puts lines at the end of a group, which gets a heading if it has none.
function append(doc, group, lines) {
  const mine = doc.blocks.filter((b) => b.under === group), last = mine[mine.length - 1];
  if (last) doc.lines.splice(last.end, 0, ...lines);
  else if (doc.headings.has(group)) {
    // Indented lines right below the heading are no part of what is put above them.
    const at = doc.headings.get(group) + 1, apart = INDENTED.test(doc.lines[at] ?? "") ? [""] : [];
    doc.lines.splice(at, 0, ...lines, ...apart);
  }
  else {
    if (doc.lines[doc.lines.length - 1] === "") doc.lines.pop();
    if (doc.lines.length && doc.lines[doc.lines.length - 1].trim()) doc.lines.push("");
    doc.lines.push(`## ${GROUPS.find((g) => g.id === group).name}`, ...lines, "");
  }
  return doc.join();
}

export const parseTodo = (text) => scan(text).blocks.map((b) => b.item);

// A whole new file.
export const fromItems = (list) =>
  `${GROUPS.map((g) => [`## ${g.name}`, ...list.filter((i) => groupOf(i) === g.id).map(newLine)].join("\n")).join("\n\n")}\n`;

export const addItems = (text, made, group) => append(scan(text), group, made.map(newLine));

export function setDone(text, id, done) {
  const doc = scan(text), block = find(doc, id);
  if (!block || block.item.done === done) return text;
  doc.lines[block.start] = doc.lines[block.start].replace(ITEM, (_all, before, _check, after, says) => `${before}${done ? "x" : " "}${after}${says}`);
  return doc.join();
}

// An item that is gone by now is added, so what was typed isn't lost. `from` is the group it
// was in when the edit began: picking no other leaves it where it has been moved since.
export function editItem(text, id, { text: name, url, group, done, from = null, alike = null }) {
  const doc = scan(text), block = find(doc, id, alike);
  if (!block) return addItems(text, [{ text: name, url, done }], group);
  if (block.item.text !== name || block.item.url !== url) {
    doc.lines[block.start] = doc.lines[block.start].replace(ITEM, (_all, before, check, after) => `${before}${check}${after}${writeContent({ text: name, url })}`);
  }
  const edited = doc.join();
  // The same item, found by its line: its id follows what it says.
  return group === block.item.group || group === from ? edited : moveItem(edited, scan(edited).blocks.find((b) => b.start === block.start).item.id, group, null);
}

export function removeItem(text, id, alike = null) {
  const doc = scan(text), block = find(doc, id, alike);
  if (!block) return text;
  doc.lines.splice(block.start, block.end - block.start);
  return doc.join();
}

// Puts an item in a group: before the item `before`, else at the group's end.
export function moveItem(text, id, group, before) {
  const doc = scan(text), block = find(doc, id);
  if (!block || before === id) return text;
  const target = doc.blocks.find((b) => b.item.id === before);
  if (target) {
    const lines = doc.lines.splice(block.start, block.end - block.start);
    doc.lines.splice(target.start - (target.start > block.start ? lines.length : 0), 0, ...lines);
    return doc.join();
  }
  const lines = doc.lines.slice(block.start, block.end);
  doc.lines.splice(block.start, lines.length);
  return append(scan(doc.join()), group, lines);
}

export function clearDone(text) {
  const doc = scan(text);
  for (const b of doc.blocks.filter((b) => b.item.done).reverse()) doc.lines.splice(b.start, b.end - b.start);
  return doc.join();
}

// Makes one change to the file, and returns what is in it then. `write` refuses when the file
// isn't what was read: someone else changed it, so the change is made again to their text.
// Refused with the same text still there, it is another problem, such as a full disk.
export async function saveChange({ read, write, change, tries = 5 }) {
  let text = await read();
  for (let left = tries; ; left--) {
    const now = text ?? fromItems([]), next = change(now);
    if (next === now) return now;
    try {
      await write(next, text);
      return next;
    } catch (e) {
      const before = text;
      text = await read();
      if (text === before || left <= 1) throw e;
    }
  }
}

// What to start the file with, or null when it is there. The list from before there was a
// file is used once: after that, a deleted file means an empty list.
export const firstText = ({ text, moved, old }) => (text !== null ? null : fromItems(moved ? [] : old));
