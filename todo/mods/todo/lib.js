// Reading what was typed, and naming links. Names come from the address alone: nothing is
// fetched, so links behind a login work too. No Herdr imports, so plain Node can test it.

// When an item is meant for, with its color in the theme. Items from before there were groups are for later.
export const GROUPS = [
  { id: "today", name: "Today", color: "ansi3" },
  { id: "week", name: "This week", color: "ansi6" },
  { id: "later", name: "Later", color: "ansi5" },
];
export const groupOf = (item) => (GROUPS.some((g) => g.id === item.group) ? item.group : "later");

// A group's items in their order, done ones last.
export function inGroup(list, group) {
  const mine = list.filter((i) => groupOf(i) === group);
  return [...mine.filter((i) => !i.done), ...mine.filter((i) => i.done)];
}

// The group after an item's, and after the last the first again.
export const nextGroup = (item) => GROUPS[(GROUPS.findIndex((g) => g.id === groupOf(item)) + 1) % GROUPS.length];

// Where an item dragged to height `y` lands: { group, before, after }, `before` or `after`
// being the item its line is drawn at. `boxes` has the { top, bottom } of each group and
// item as drawn. Null where it already is. Done items stay last, so an open one is placed
// among the open ones and a done one among the done.
export function dropSpot(list, id, y, boxes) {
  const item = list.find((i) => i.id === id);
  const drawn = GROUPS.filter((g) => boxes.get(g.id));
  if (!item || !drawn.length) return null;
  const group = (drawn.find((g) => y < boxes.get(g.id).bottom) ?? drawn[drawn.length - 1]).id;
  const all = inGroup(list, group), mine = all.filter((i) => Boolean(i.done) === Boolean(item.done) && boxes.get(i.id));
  const next = mine.find((i) => y < (boxes.get(i.id).top + boxes.get(i.id).bottom) / 2);
  const before = next?.id ?? null, last = mine[mine.length - 1]?.id ?? null;
  if (groupOf(item) === group) {
    const at = mine.findIndex((i) => i.id === id);
    if (before === id || before === (mine[at + 1]?.id ?? null)) return null;
  }
  // Without any of its kind there, an open item goes above the done ones, a done one below.
  return { group, before, after: before ? null : last ?? (item.done ? all[all.length - 1]?.id ?? null : null) };
}

const LINK = /\bhttps?:\/\/[^\s<>"]+/gi;
// Typed without https://. Only with a path: "notes.md" and "e.g." aren't links.
const BARE = /^(?:www\.[\w-]+(?:\.[\w-]+)+|[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}(?::\d+)?(?=\/))(?:[/?#]\S*)?$/i;
const MARKDOWN = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/i;

// Punctuation after a link in a sentence isn't part of it; a closing bracket it opened is.
function trimLink(url) {
  for (;;) {
    const last = url.slice(-1);
    const open = { ")": "(", "]": "[", "}": "{" }[last];
    if (open ? url.split(open).length < url.split(last).length : /[.,;:!?'*]/.test(last)) url = url.slice(0, -1);
    else return url;
  }
}

// "example.com/x" → "https://example.com/x"; "" stays "".
export function normalizeUrl(raw) {
  const url = raw.trim();
  return !url || /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`;
}

// What was typed → the items it makes: a link alone is named from its address, several
// links alone make one item each, and a link within text becomes that text's link.
export function parseEntry(raw) {
  const text = raw.trim().replace(/\s+/g, " ");
  if (!text) return [];
  const md = MARKDOWN.exec(text);
  if (md) return [{ text: md[1].trim(), url: md[2] }];
  if (BARE.test(text)) return [linkItem(normalizeUrl(text))];
  const links = (text.match(LINK) ?? []).map(trimLink);
  if (!links.length) return [{ text, url: "" }];
  let rest = text;
  for (const link of links) rest = rest.replace(link, " ");
  if (!/[\p{L}\p{N}]/u.test(rest)) return [...new Set(links)].map(linkItem);
  // The first is the item's link; any others stay in the text as they are.
  const words = text.replace(links[0], " ").replace(/\(\s*\)|\[\s*\]/g, " ").replace(/\s+/g, " ").replace(/\s+([.,;!?)])/g, "$1");
  return [{ text: words.trim().replace(/\s*[:–—-][.,;]?$/, ""), url: links[0] }];
}

// What the edit form says an item is now. A link it had stays as written unless it was changed,
// and a link typed into the text becomes the item's, unless it has one.
export function readForm(item, rawText, rawUrl) {
  const text = rawText.trim(), was = item.url ?? "", url = rawUrl.trim() === was ? was : normalizeUrl(rawUrl);
  if (url) return { text: text || urlLabel(url), url };
  const read = parseEntry(text);
  return read.length === 1 ? read[0] : { text, url };
}

const linkItem = (url) => ({ text: urlLabel(url), url });

export function splitUrl(url) {
  const m = /^([a-z][a-z0-9+.-]*):(?:\/\/)?([^/?#]*)([^?#]*)(?:\?([^#]*))?(?:#(.*))?$/i.exec(url);
  if (!m) return null;
  const query = {};
  for (const pair of (m[4] ?? "").split("&")) {
    const at = pair.indexOf("=");
    if (at > 0) query[decode(pair.slice(0, at))] = decode(pair.slice(at + 1));
  }
  return {
    scheme: m[1].toLowerCase(),
    host: m[2].replace(/^.*@/, "").replace(/^www\./i, "").toLowerCase(),
    parts: m[3].split("/").filter(Boolean).map(decode),
    query,
    hash: m[5] ?? "",
  };
}

function decode(s) {
  try { return decodeURIComponent(s.replace(/\+/g, " ")); } catch { return s; }
}

const on = (host, domain) => host === domain || host.endsWith(`.${domain}`);
const ISSUE = /^[A-Z][A-Z0-9_]+-\d+$/;
const GOOGLE = { document: "Google Docs", spreadsheets: "Google Sheets", presentation: "Google Slides", forms: "Google Forms" };
const SITES = [
  ["github.com", "GitHub"], ["gitlab.com", "GitLab"], ["bitbucket.org", "Bitbucket"], ["slack.com", "Slack"],
  ["figma.com", "Figma"], ["notion.so", "Notion"], ["notion.site", "Notion"], ["linear.app", "Linear"],
  ["youtube.com", "YouTube"], ["youtu.be", "YouTube"], ["stackoverflow.com", "Stack Overflow"], ["drive.google.com", "Google Drive"],
];

// The short name of where a link goes: "GitHub", or the host.
export function siteName(url) {
  const u = splitUrl(url);
  if (!u?.host) return u?.scheme ?? url;
  if (on(u.host, "atlassian.net")) return u.parts[0] === "wiki" ? "Confluence" : "Jira";
  if (u.host === "docs.google.com") return GOOGLE[u.parts[0]] ?? "Google Docs";
  return SITES.find(([domain]) => on(u.host, domain))?.[1] ?? u.host;
}

// A site's color in the theme; null for the rest. Only colors no group has, so a label
// never looks like it belongs to one.
const SITE_COLORS = {
  GitHub: "ansi2", "Google Sheets": "ansi2", "Google Drive": "ansi2",
  Jira: "ansi4", Confluence: "ansi4", Bitbucket: "ansi4", Linear: "ansi4", "Google Docs": "ansi4",
  Slack: "ansi1", GitLab: "ansi1", Figma: "ansi1", YouTube: "ansi1", "Stack Overflow": "ansi1", "Google Slides": "ansi1",
};
export const siteColor = (url) => SITE_COLORS[siteName(url)] ?? null;

const isId = (s) => /^\d+$/.test(s) || (/^[0-9a-f-]{7,}$/i.test(s) && /\d/.test(s)) || (/^[\w-]{16,}$/.test(s) && /\d/.test(s) && /[A-Z]/.test(s) && !/[-_].*[-_]/.test(s));

// "how-to-bake-bread.html" → "How to bake bread"
function words(slug) {
  const text = slug.replace(/\.(html?|php|aspx?)$/i, "").replace(/[-_+\s]+/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function gitLabel({ parts }) {
  const at = parts.indexOf("-"); // GitLab puts "-" between the project and the rest
  const [project, rest] = at > 0 ? [parts.slice(0, at), parts.slice(at + 1)] : [parts.slice(0, 2), parts.slice(2)];
  if (project.length < 2) return null;
  const repo = project[project.length - 1], [kind, id] = rest;
  if (id && /^(pull|pull-requests)$/.test(kind)) return `${repo} PR #${id}`;
  if (id && kind === "merge_requests") return `${repo} MR !${id}`;
  if (id && kind === "issues" && /^\d+$/.test(id)) return `${repo} #${id}`;
  if (id && /^commits?$/.test(kind)) return `${repo} ${/^[0-9a-f]{12,}$/i.test(id) ? id.slice(0, 7) : id}`;
  if (kind === "releases" && rest[1] === "tag" && rest[2]) return `${repo} ${rest[2]}`;
  if (/^(blob|src|tree)$/.test(kind) && rest.length > 2) return `${repo}: ${rest[rest.length - 1]}`;
  return project.join("/");
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function slackLabel({ parts }) {
  const sent = /^p(\d{10})\d{6}$/.exec(parts[2] ?? "");
  if (parts[0] !== "archives" || !sent) return parts[0] === "archives" || parts[0] === "client" ? "Slack channel" : null;
  const d = new Date(Number(sent[1]) * 1000), two = (n) => String(n).padStart(2, "0");
  return `Slack message, ${MONTHS[d.getMonth()]} ${d.getDate()} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

// A name for a link, from its address.
export function urlLabel(url) {
  const u = splitUrl(url);
  if (!u?.host) return url;
  const { host, parts, query } = u, site = siteName(url);
  const issue = parts.find((p) => ISSUE.test(p)) ?? (ISSUE.test(query.selectedIssue ?? "") ? query.selectedIssue : null);
  if (site === "Linear" && issue) return [issue, words(parts[parts.indexOf(issue) + 1] ?? "")].filter(Boolean).join(" ");
  if (issue && (site === "Jira" || parts.includes("browse"))) return issue;
  const special =
    /^(GitHub|GitLab|Bitbucket)$/.test(site) ? gitLabel(u)
    : site === "Slack" ? slackLabel(u)
    : site === "Notion" ? words((parts[parts.length - 1] ?? "").replace(/-?[0-9a-f]{32}$/i, "")) || "Notion page"
    : site === "Figma" && parts[2] ? words(parts[2])
    : site === "YouTube" && (query.v || host === "youtu.be") ? "YouTube video"
    : GOOGLE[parts[0]] && host === "docs.google.com" ? { document: "Google Doc", spreadsheets: "Google Sheet", presentation: "Google Slides", forms: "Google Form" }[parts[0]]
    : host === "drive.google.com" ? (parts.includes("folders") ? "Google Drive folder" : "Google Drive file")
    : null;
  if (special) return special;
  // The last part of the path that says something; an id alone goes with what comes before it.
  const path = parts.length ? parts : u.hash.split(/[/?]/).filter(Boolean).map(decode);
  const said = path.filter((p) => !/^(index(\.\w+)?|home|#|!)$/i.test(p));
  const last = said[said.length - 1];
  if (!last) return host;
  if (!isId(last)) return words(last) || host;
  const before = [...said].reverse().find((p) => !isId(p));
  return `${before ? words(before) : host} ${last.length > 12 ? `${last.slice(0, 8)}…` : last}`;
}

// A Slack web link → the address that opens it in the Slack app, or null when it can't be made.
// `teamOf` finds a workspace's id from its name.
export async function slackDeepLink(url, teamOf) {
  const u = splitUrl(url);
  if (!u || !on(u.host, "slack.com")) return null;
  const [kind, a = "", b = ""] = u.parts;
  let team, channel, ts;
  if (kind === "client" && /^[TE][A-Z0-9]+$/.test(a)) [team, channel] = [a, b];
  else if (kind === "archives") {
    channel = a;
    const sent = /^p(\d{10})(\d{6})$/.exec(b);
    if (sent) ts = `${sent[1]}.${sent[2]}`;
    team = await teamOf(u.host.split(".")[0]);
  }
  if (!team || !/^[CDG][A-Z0-9]+$/.test(channel ?? "")) return null;
  const thread = /^\d+\.\d+$/.test(u.query.thread_ts ?? "") ? `&thread_ts=${u.query.thread_ts}` : "";
  return `slack://channel?team=${team}&id=${channel}${ts ? `&message=${ts}` : ""}${thread}`;
}

// A workspace's id, from the file where Slack's app keeps the ones signed in.
export function slackTeam(stateText, domain) {
  try {
    const found = Object.values(JSON.parse(stateText).workspaces ?? {}).find((w) => w?.domain?.toLowerCase() === domain.toLowerCase());
    return found?.id ?? null;
  } catch {
    return null;
  }
}
