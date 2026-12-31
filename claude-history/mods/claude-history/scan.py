#!/usr/bin/env python3
"""Index Claude Code sessions for the claude-history Herdr mod.

Usage:
  scan.py        every session transcript, grouped info, plus live sessions (JSON on stdout)
  scan.py live   only the live sessions

Reads ~/.claude/projects/<dir>/<sessionId>.jsonl (top level only; sub-agent
transcripts live deeper and are skipped) and ~/.claude/sessions/<pid>.json.
These are Claude Code's internal files, not a public format: every field is
optional here, and a file that can't be read is skipped, never fatal.

Results per transcript are cached by (mtime, size) in
~/.cache/herdr-claude-history/index.json, so only changed files are re-read.
"""

import calendar
import json
import os
import re
import subprocess
import sys
import time

HOME = os.path.expanduser("~")
PROJECTS = os.path.join(HOME, ".claude", "projects")
SESSIONS = os.path.join(HOME, ".claude", "sessions")
CACHE_DIR = os.path.join(HOME, ".cache", "herdr-claude-history")
CACHE = os.path.join(CACHE_DIR, "index.json")
CACHE_VERSION = 5
REPO_TTL = 24 * 3600  # re-ask git about a folder once a day
TAIL_BYTES = 512 * 1024
PROMPT_MAX = 300

TYPED = (b"ai-title", b"custom-title", b"agent-name", b"last-prompt")
ENTRY_RE = re.compile(rb'"entrypoint":"([^"\\]+)"')
BRANCH_RE = re.compile(rb'"gitBranch":"((?:[^"\\]|\\.)*)"')
COMMAND_RE = re.compile(r"<command-name>\s*(/?[^<\s]+)\s*</command-name>")
ARGS_RE = re.compile(r"<command-args>(.*?)</command-args>", re.S)
# Commands that steer Claude Code itself and ask Claude nothing.
STEERING = {"/" + c for c in (
    "clear compact config context cost effort exit fast help login logout mcp model "
    "permissions plugin quit rename resume status usage").split()}


def clean(text):
    if not isinstance(text, str):
        return None
    text = " ".join(text.split())
    if not text:
        return None
    return text[:PROMPT_MAX]


def user_text(record):
    """The person's own words in a user record, or None for tool results, meta and commands."""
    if record.get("isMeta") or record.get("isSidechain") or record.get("isCompactSummary"):
        return None
    content = (record.get("message") or {}).get("content")
    if isinstance(content, str):
        parts = [content]
    elif isinstance(content, list):
        parts = [c.get("text") for c in content if isinstance(c, dict) and c.get("type") == "text"]
    else:
        return None
    for part in parts:
        if not isinstance(part, str):
            continue
        part = part.strip()
        # A slash command: "/run-import <its arguments>".
        command = COMMAND_RE.search(part)
        if command:
            if "/" + command.group(1).lstrip("/") in STEERING:
                return None
            args = ARGS_RE.search(part)
            return clean(command.group(1) + (" " + args.group(1) if args else ""))
        # Hook output, IDE context and system reminders arrive wrapped in tags.
        if part and not part.startswith(("<", "[Request interrupted")):
            return clean(part)
    return None


def claude_text(record):
    """What Claude wrote in an assistant record, without its Markdown marks, or None."""
    message = record.get("message") or {}
    if record.get("isSidechain") or record.get("isApiErrorMessage") or message.get("model") == "<synthetic>":
        return None
    content = message.get("content")
    if not isinstance(content, list):
        return None
    text = "\n".join(c["text"] for c in content
                     if isinstance(c, dict) and c.get("type") == "text" and isinstance(c.get("text"), str))
    return clean(re.sub(r"\*\*|`+|^#+ ", "", text, flags=re.M))


def last_message(tail):
    """The last thing the person or Claude said, from the end of a transcript."""
    for raw in reversed(tail.splitlines()):
        by = "claude" if b'"type":"assistant"' in raw else "you" if b'"type":"user"' in raw else None
        if not by:
            continue
        try:
            rec = json.loads(raw)
        except ValueError:
            continue  # the first line of the tail is cut
        if rec.get("type") not in ("assistant", "user"):
            continue
        text = claude_text(rec) if rec["type"] == "assistant" else user_text(rec)
        if text:
            return {"by": "claude" if rec["type"] == "assistant" else "you", "text": text}
    return None


def parse(path):
    cwd = None
    titles = {}
    last_prompt = None
    first_prompt = None
    background = None
    with open(path, "rb") as f:
        for raw in f:
            if raw.startswith(b'{"type":"'):
                end = raw.find(b'"', 9)
                kind = raw[9:end]
                if kind not in TYPED:
                    continue
                try:
                    rec = json.loads(raw)
                except ValueError:
                    continue
                if kind == b"ai-title":
                    titles["ai"] = rec.get("aiTitle") or titles.get("ai")
                elif kind == b"custom-title":
                    titles["custom"] = rec.get("customTitle") or titles.get("custom")
                elif kind == b"agent-name":
                    titles["agent"] = rec.get("agentName") or titles.get("agent")
                elif kind == b"last-prompt":
                    last_prompt = clean(rec.get("lastPrompt")) or last_prompt
                continue
            # "sdk-cli" and the like: a program started it. Once a person resumes it, it's theirs.
            if background is not False:
                entry = ENTRY_RE.search(raw)
                if entry:
                    background = entry.group(1).startswith(b"sdk-")
            need_cwd = cwd is None and b'"cwd":"' in raw
            need_prompt = first_prompt is None and b'"type":"user"' in raw
            if not (need_cwd or need_prompt):
                continue
            try:
                rec = json.loads(raw)
            except ValueError:
                continue
            if need_cwd and isinstance(rec.get("cwd"), str):
                cwd = rec["cwd"]
            if need_prompt and rec.get("type") == "user":
                first_prompt = user_text(rec)

    branch = None
    last = None
    try:
        with open(path, "rb") as f:
            f.seek(0, os.SEEK_END)
            size = f.tell()
            f.seek(max(0, size - TAIL_BYTES))
            tail = f.read()
            last = last_message(tail)
            found = BRANCH_RE.findall(tail)
            if found:
                branch = json.loads(b'"' + found[-1] + b'"')
    except (OSError, ValueError):
        pass

    title = clean(titles.get("custom") or titles.get("ai") or titles.get("agent"))
    if not cwd or not (title or first_prompt):
        return None  # an empty session: nothing was ever asked
    return {
        "cwd": cwd,
        "branch": branch if branch and branch != "HEAD" else None,
        "title": title or first_prompt,
        "prompt": last_prompt or first_prompt,
        "first": first_prompt,
        "last": last or ({"by": "you", "text": last_prompt} if last_prompt else None),
        "background": bool(background),
    }


def repo_of(cwd):
    """(repo root, repo name) for a folder: worktrees and subfolders resolve to their repo."""
    try:
        out = subprocess.run(
            ["git", "-C", cwd, "rev-parse", "--path-format=absolute", "--git-common-dir"],
            capture_output=True, text=True, timeout=5,
        )
        if out.returncode == 0 and out.stdout.strip():
            common = out.stdout.strip().rstrip("/")
            root = os.path.dirname(common) if os.path.basename(common) == ".git" else common
            if root.endswith(".git"):
                root = root[:-4]
            return root, os.path.basename(root) or root
    except (OSError, subprocess.SubprocessError):
        pass
    name = "~" if cwd == HOME else (os.path.basename(cwd.rstrip("/")) or cwd)
    return cwd, name


def load_cache():
    try:
        with open(CACHE) as f:
            data = json.load(f)
        if data.get("version") == CACHE_VERSION:
            return data
    except (OSError, ValueError):
        pass
    return {"version": CACHE_VERSION, "files": {}, "repos": {}}


def save_cache(cache):
    try:
        os.makedirs(CACHE_DIR, exist_ok=True)
        tmp = CACHE + ".tmp"
        with open(tmp, "w") as f:
            json.dump(cache, f)
        os.replace(tmp, CACHE)
    except OSError:
        pass


LSTART = "%a %b %d %H:%M:%S %Y"


def same_start(recorded, actual):
    """procStart is written in UTC, ps prints local time: compare as instants (either reading)."""
    if not recorded:
        return True
    try:
        parsed = time.strptime(" ".join(str(recorded).split()), LSTART)
    except ValueError:
        return True
    return min(abs(calendar.timegm(parsed) - actual), abs(time.mktime(parsed) - actual)) <= 2


def live_sessions():
    """Running Claude Code processes: ~/.claude/sessions/<pid>.json whose process still runs."""
    found = []
    try:
        names = os.listdir(SESSIONS)
    except OSError:
        return found
    for name in names:
        if not name.endswith(".json"):
            continue
        try:
            with open(os.path.join(SESSIONS, name)) as f:
                rec = json.load(f)
            pid = int(rec.get("pid"))
        except (OSError, ValueError, TypeError):
            continue
        try:
            os.kill(pid, 0)
        except ProcessLookupError:
            continue
        except PermissionError:
            pass
        except OSError:
            continue
        found.append(rec)
    if not found:
        return []
    # A record left by a crash can point at a pid that was reused: compare start times.
    try:
        out = subprocess.run(
            ["ps", "-o", "pid=,lstart=", "-p", ",".join(str(r["pid"]) for r in found)],
            capture_output=True, text=True, timeout=5,
            env={**os.environ, "LC_ALL": "C"},  # dates in the form LSTART reads
        ).stdout
        started = {}
        for line in out.splitlines():
            parts = line.split(None, 1)
            if len(parts) == 2:
                started[int(parts[0])] = time.mktime(time.strptime(" ".join(parts[1].split()), LSTART))
        found = [
            r for r in found
            if int(r["pid"]) in started and same_start(r.get("procStart"), started[int(r["pid"])])
        ]
    except (OSError, subprocess.SubprocessError, ValueError):
        pass
    return [
        {
            "id": r.get("sessionId"),
            "pid": r.get("pid"),
            "cwd": r.get("cwd"),
            "status": r.get("status"),
            "name": r.get("name"),
        }
        for r in found
        if r.get("sessionId")
    ]


def scan():
    started = time.time()
    cache = load_cache()
    files = {}
    try:
        dirs = os.listdir(PROJECTS)
    except OSError:
        dirs = []
    for d in dirs:
        folder = os.path.join(PROJECTS, d)
        try:
            entries = os.scandir(folder)
        except OSError:
            continue
        with entries:
            for e in entries:
                if not e.name.endswith(".jsonl") or not e.is_file():
                    continue
                try:
                    st = e.stat()
                except OSError:
                    continue
                key = e.path
                old = cache["files"].get(key)
                if old and old.get("mtime") == st.st_mtime and old.get("size") == st.st_size:
                    files[key] = old
                    continue
                try:
                    data = parse(e.path)
                except OSError:
                    data = None
                files[key] = {"mtime": st.st_mtime, "size": st.st_size, "data": data}
    cache["files"] = files

    now = time.time()
    repos = cache.get("repos", {})
    sessions = []
    for path, entry in files.items():
        data = entry.get("data")
        if not data:
            continue
        cwd = data["cwd"]
        gone = not os.path.isdir(cwd)
        if gone:
            repo, repo_name = None, None
        else:
            known = repos.get(cwd)
            if not known or now - known.get("at", 0) > REPO_TTL:
                root, name = repo_of(cwd)
                known = {"root": root, "name": name, "at": now}
                repos[cwd] = known
            repo, repo_name = known["root"], known["name"]
        sessions.append({
            "id": os.path.basename(path)[:-len(".jsonl")],
            "mtime": int(entry["mtime"] * 1000),
            "cwd": cwd,
            "gone": gone,
            "repo": repo,
            "repoName": repo_name,
            "branch": data.get("branch"),
            "title": data.get("title"),
            "prompt": data.get("prompt"),
            "first": data.get("first"),
            "last": data.get("last"),
            "background": data.get("background", False),
        })
    cache["repos"] = {k: v for k, v in repos.items() if os.path.isdir(k)}
    save_cache(cache)
    sessions.sort(key=lambda s: s["mtime"], reverse=True)
    return {
        "sessions": sessions,
        "live": live_sessions(),
        "home": HOME,
        "ms": int((time.time() - started) * 1000),
    }


def main():
    if len(sys.argv) > 1 and sys.argv[1] == "live":
        out = {"live": live_sessions()}
    else:
        out = scan()
    json.dump(out, sys.stdout, ensure_ascii=False)


if __name__ == "__main__":
    main()
