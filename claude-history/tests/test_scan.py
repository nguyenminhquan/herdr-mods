"""scan.py against a made-up home folder. Run: python3 claude-history/tests/test_scan.py"""

import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import unittest

SCAN = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../mods/claude-history/scan.py")


class Scan(unittest.TestCase):
    def setUp(self):
        self.home = os.path.realpath(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.home)

    def folder(self, name):
        path = os.path.join(self.home, name)
        os.makedirs(path, exist_ok=True)
        return path

    def session(self, sid, cwd, *records, project="p", at=None):
        path = os.path.join(self.folder(f".claude/projects/{project}"), f"{sid}.jsonl")
        with open(path, "w") as f:
            for r in records:
                # As Claude Code writes them: no spaces, and only title records start with their type.
                r = {"parentUuid": None, "cwd": cwd, **r} if r["type"] == "user" else r
                f.write(json.dumps(r, separators=(",", ":")) + "\n")
        if at:
            os.utime(path, (at, at))
        return path

    def live(self, name, **record):
        with open(os.path.join(self.folder(".claude/sessions"), f"{name}.json"), "w") as f:
            json.dump(record, f)

    def scan(self, *args, **env):
        out = subprocess.run([sys.executable, "-I", SCAN, *args], env={**os.environ, "HOME": self.home, **env},
                             capture_output=True, text=True, check=True)
        return json.loads(out.stdout)

    def one(self):
        found = self.scan()["sessions"]
        self.assertEqual(len(found), 1)
        return found[0]

    def test_no_claude_folder(self):
        self.assertEqual(self.scan()["sessions"], [])

    def test_a_session(self):
        cwd = self.folder("work")
        self.session("a1", cwd,
                     {"type": "user", "gitBranch": "main", "message": {"content": "fix the login"}},
                     {"type": "user", "gitBranch": "fix/login", "message": {"content": "and the test"}},
                     {"type": "ai-title", "aiTitle": "Login fix"},
                     {"type": "last-prompt", "lastPrompt": "and  the\ntest"})
        s = self.one()
        self.assertEqual((s["id"], s["title"], s["prompt"], s["branch"]), ("a1", "Login fix", "and the test", "fix/login"))
        self.assertEqual((s["cwd"], s["gone"], s["repo"], s["repoName"]), (cwd, False, cwd, "work"))

    def test_own_title_wins_and_the_first_prompt_stands_in(self):
        cwd = self.folder("work")
        ask = {"type": "user", "message": {"content": "hello"}}
        self.session("a", cwd, ask, {"type": "custom-title", "customTitle": "Mine"}, {"type": "ai-title", "aiTitle": "Its"})
        self.session("b", cwd, ask)
        self.assertEqual({s["id"]: s["title"] for s in self.scan()["sessions"]}, {"a": "Mine", "b": "hello"})

    def test_the_first_prompt_is_the_persons_own(self):
        self.session("a", self.folder("work"),
                     {"type": "user", "isMeta": True, "message": {"content": "meta"}},
                     {"type": "user", "message": {"content": [{"type": "tool_result", "content": "x"}]}},
                     {"type": "user", "message": {"content": "<system-reminder>x</system-reminder>"}},
                     {"type": "user", "message": {"content": [{"type": "text", "text": "the real one"}]}})
        self.assertEqual(self.one()["title"], "the real one")

    def test_a_slash_command_is_a_prompt(self):
        self.session("a", self.folder("work"), {"type": "user", "message": {
            "content": "<command-name>/review</command-name><command-args>the branch</command-args>"}})
        self.assertEqual(self.one()["title"], "/review the branch")

    def test_first_and_last_message(self):
        cwd = self.folder("work")
        you = lambda text, **more: {"type": "user", "message": {"content": text}, **more}
        claude = lambda *content, **more: {"parentUuid": "x", "type": "assistant", "message": {"content": list(content)}, **more}
        text = lambda s: {"type": "text", "text": s}
        self.session("reply", cwd, you("fix it"), claude(text("On it.")), you("and test"),
                     claude({"type": "tool_use", "name": "Bash"}), claude(text("## Done\n\n**All** `10` tests\npass.")))
        self.session("asked", cwd, you("one"), claude(text("two")), you("three"))
        # What isn't a message, at both ends.
        self.session("noise", cwd,
                     you("<command-name>/clear</command-name><command-args></command-args>"),
                     you("a summary of before", isCompactSummary=True), you("the question"), claude(text("the answer")),
                     claude(text("API Error"), isApiErrorMessage=True), you("[Request interrupted by user]"),
                     claude(text("a helper's"), isSidechain=True),
                     you("<command-name>/exit</command-name>"), you("<local-command-stdout>Bye!</local-command-stdout>"))
        self.session("nothing", cwd, you("<command-name>/model</command-name><command-args>opus</command-args>"))
        # A last message too far back for the tail: the recorded last prompt stands in.
        self.session("far", cwd, you("start"), {"type": "last-prompt", "lastPrompt": "the latest"},
                     you([{"type": "tool_result", "content": "x" * 600000}]))
        found = {s["id"]: (s["first"], s["last"]) for s in self.scan()["sessions"]}
        self.assertEqual(found, {
            "reply": ("fix it", {"by": "claude", "text": "Done All 10 tests pass."}),
            "asked": ("one", {"by": "you", "text": "three"}),
            "noise": ("the question", {"by": "claude", "text": "the answer"}),
            "far": ("start", {"by": "you", "text": "the latest"}),
        })

    def test_what_a_program_started_is_background(self):
        cwd = self.folder("work")
        ask = lambda by, text="hi": {"type": "user", "entrypoint": by, "message": {"content": text}}
        self.session("script", cwd, ask("sdk-cli"), ask("sdk-cli"))
        self.session("python", cwd, ask("sdk-py"))
        self.session("mine", cwd, ask("cli"))
        self.session("editor", cwd, ask("claude-vscode"))
        self.session("old", cwd, {"type": "user", "message": {"content": "hi"}})
        # Resumed by a person later, or only quoting the word.
        self.session("resumed", cwd, ask("sdk-cli"), ask("cli"))
        self.session("quoted", cwd, ask("cli", 'it says "entrypoint":"sdk-cli" there'))
        self.assertEqual({s["id"] for s in self.scan()["sessions"] if s["background"]}, {"script", "python"})

    def test_empty_and_broken_ones_are_skipped(self):
        cwd = self.folder("work")
        self.session("empty", cwd, {"type": "mode", "mode": "normal"})
        with open(self.session("broken", cwd), "w") as f:
            f.write('{"type":"user","cwd":"/x\nnot json\n')
        self.session("ok", cwd, {"type": "user", "message": {"content": "hi"}})
        self.assertEqual([s["id"] for s in self.scan()["sessions"]], ["ok"])

    def test_newest_first_and_a_deleted_folder(self):
        ask = {"type": "user", "message": {"content": "hi"}}
        now = time.time()
        self.session("old", self.folder("a"), ask, at=now - 100)
        self.session("new", os.path.join(self.home, "deleted"), ask, at=now)
        found = self.scan()["sessions"]
        self.assertEqual([(s["id"], s["gone"], s["repo"]) for s in found],
                         [("new", True, None), ("old", False, os.path.join(self.home, "a"))])

    def test_worktrees_and_subfolders_belong_to_their_repo(self):
        repo = self.folder("app")
        git = lambda *a: subprocess.run(["git", "-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.com", *a],
                                        check=True, capture_output=True)
        git("init", "-q")
        git("commit", "-q", "--allow-empty", "-m", "x")
        tree = os.path.join(self.home, "app-fix")
        git("worktree", "add", "-q", tree)
        ask = {"type": "user", "message": {"content": "hi"}}
        for i, cwd in enumerate([repo, self.folder("app/src"), tree]):
            self.session(f"s{i}", cwd, ask)
        self.assertEqual({(s["repo"], s["repoName"]) for s in self.scan()["sessions"]}, {(repo, "app")})

    def test_a_changed_file_is_read_again(self):
        cwd = self.folder("work")
        self.session("a", cwd, {"type": "user", "message": {"content": "first"}}, at=1000)
        self.assertEqual(self.one()["title"], "first")
        self.assertEqual(self.one()["title"], "first")
        self.session("a", cwd, {"type": "user", "message": {"content": "second one"}}, at=2000)
        self.assertEqual(self.one()["title"], "second one")

    def test_only_sessions_still_running_are_live(self):
        started = subprocess.run(["ps", "-o", "lstart=", "-p", str(os.getpid())], env={**os.environ, "LC_ALL": "C"},
                                 capture_output=True, text=True, check=True).stdout.strip()
        ended = subprocess.Popen(["true"])
        ended.wait()
        self.live("mine", pid=os.getpid(), sessionId="mine", cwd="/x", procStart=started)
        self.live("ended", pid=ended.pid, sessionId="ended", procStart=started)
        # This process's pid, but recorded by one that started at another time.
        self.live("reused", pid=os.getpid(), sessionId="reused", procStart="Mon Jan  1 00:00:00 2024")
        # On Linux the start isn't a date: the pid alone has to do.
        self.live("ticks", pid=os.getpid(), sessionId="ticks", procStart="123456")
        self.live("broken", pid="?")
        for lang in ("C", "de_DE.UTF-8"):
            found = self.scan("live", LANG=lang, LC_ALL=lang)["live"]
            self.assertEqual(sorted(r["id"] for r in found), ["mine", "ticks"], lang)


if __name__ == "__main__":
    unittest.main()
