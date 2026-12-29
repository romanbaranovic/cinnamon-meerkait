"""Run with: python3 tests/hook_test.py"""
import sys
sys.dont_write_bytecode = True
import importlib.machinery, importlib.util, json, os, subprocess, tempfile, time, unittest
from pathlib import Path
HOOK = Path(__file__).parent.parent / "hooks" / "meerkait-hook"


class HookTest(unittest.TestCase):
    def setUp(self):
        self.t = tempfile.TemporaryDirectory()
        self.home = Path(self.t.name)
        self.addCleanup(self.t.cleanup)

    def send(self, name, entry="cli", program=(), **more):
        env = {**os.environ, "XDG_RUNTIME_DIR": self.t.name, "HOME": self.t.name, "CLAUDE_CODE_ENTRYPOINT": entry,
               "WINDOWID": "77", "GHOSTTY_SURFACE_ID": "0xab"}
        r = subprocess.run([HOOK, *program], input=json.dumps({"session_id": "s1", "cwd": "/x/projekt", "hook_event_name": name, **more}),
                           text=True, capture_output=True, env=env)
        self.assertEqual((r.returncode, r.stdout, r.stderr), (0, "", ""))
        f = self.home / "meerkait" / "s1.json"
        return json.loads(f.read_text()) if f.exists() else None

    def test_turn(self):
        self.assertEqual(self.send("SessionStart", source="startup")["state"], "idle")
        d = self.send("UserPromptSubmit", prompt="oprav  to")
        self.assertEqual((d["state"], d["title"], d["project"], d["window"], d["surface"]), ("working", "oprav to", "projekt", 77, "0xab"))
        d = self.send("Stop", last_assistant_message="**Hotovo**, `x`", background_tasks=[])
        self.assertEqual((d["state"], d["message"]), ("done", "Hotovo, x"))
        self.assertIsNone(self.send("SessionEnd", reason="other"))

    def test_question_and_answer(self):
        self.send("UserPromptSubmit", prompt="a")
        d = self.send("PermissionRequest", tool_name="Bash", tool_input={"description": "Zmazať súbor"})
        self.assertEqual((d["state"], d["message"]), ("needs", "Zmazať súbor"))
        again = self.send("Notification", notification_type="permission_prompt", message="x")
        self.assertEqual(again["since"], d["since"])  # no second alert
        self.assertEqual(self.send("PostToolUse", agent_id="iny")["state"], "needs")
        self.assertEqual(self.send("PostToolUse")["state"], "working")
        q = self.send("PreToolUse", tool_name="AskUserQuestion", tool_input={"questions": [{"question": "Ktorú?"}]})
        self.assertEqual(q["message"], "Ktorú?")

    def test_quiet_events(self):
        d = self.send("UserPromptSubmit", prompt="a")
        self.assertEqual(self.send("PostToolUse"), d)
        self.assertEqual(self.send("Notification", notification_type="idle_prompt"), d)
        self.assertEqual(self.send("SessionStart", source="compact"), d)
        self.assertEqual(self.send("Interrupt")["state"], "idle")

    def test_other_endings(self):
        self.assertEqual(self.send("StopFailure", error="rate_limit")["state"], "failed")
        self.assertEqual(self.send("Stop", background_tasks=[{"type": "subagent"}])["state"], "working")
        self.assertEqual(self.send("Stop", background_tasks=[{"type": "shell"}])["state"], "done")

    def test_scripts_are_ignored(self):
        self.assertIsNone(self.send("UserPromptSubmit", entry="sdk-cli", prompt="a"))

    def test_blocked_prompt(self):
        b = self.home / ".claude" / "hooks" / ".upozornene-pauzy"
        b.mkdir(parents=True)
        (b / "s1").write_text("x")
        self.assertEqual(self.send("UserPromptSubmit", prompt="a")["state"], "idle")

    def test_codex(self):
        d = self.send("PermissionRequest", program=("codex",), tool_name="Bash", tool_input={"command": "ls"})
        self.assertEqual((d["program"], d["state"], d["message"]), ("codex", "needs", "ls"))
        self.assertEqual(self.send("PostToolUse", program=("codex",))["state"], "working")

    def test_antigravity_status_line_stays(self):
        for data in (b'{"agent_state": "idle"}', b"broken"):
            r = subprocess.run([HOOK, "agy", "sh", "-c", "cat; echo ' riadok'"], input=data, capture_output=True)
            self.assertEqual((r.returncode, r.stdout), (0, data + b" riadok\n"))

    def limits(self, program):
        return [(x["name"], x["used"]) for x in
                json.loads((self.home / "meerkait" / "limits" / f"{program}.json").read_text())["limits"]]

    def test_limits(self):
        soon = time.time() + 3600
        env = {**os.environ, "XDG_RUNTIME_DIR": self.t.name, "HOME": self.t.name}

        def status(mode, data):
            raw = json.dumps(data).encode()
            r = subprocess.run([HOOK, mode, "cat"], input=raw, capture_output=True, env=env)
            self.assertEqual((r.returncode, r.stdout, r.stderr), (0, raw, b""))

        def claude(used, resets):
            status("claude-status", {"rate_limits": {"five_hour": {"used_percentage": used, "resets_at": resets}}})
            return self.limits("claude")

        self.assertEqual(claude(30, soon), [("5 h", 30)])
        self.assertEqual(claude(20, soon), [("5 h", 30)])  # an older session reports late
        self.assertEqual(claude(90, soon - 3000), [("5 h", 30)])
        self.assertEqual(claude(2, soon + 18000), [("5 h", 2)])
        status("claude-status", {})
        self.assertEqual(self.limits("claude"), [("5 h", 2)])
        status("agy", {"quota": {"gemini-5h": {"remaining_fraction": 0.98, "reset_time": "2099-01-01T00:00:00Z"},
                                 "3p-5h": {"remaining_fraction": 1}, "3p-weekly": {"remaining_fraction": 0.5}}})
        self.assertEqual(self.limits("antigravity"), [("5 h", 2), ("7 d (3p)", 50)])
        log = self.home / "c.jsonl"
        log.write_text(json.dumps({"payload": {"rate_limits": {"primary": {
            "used_percent": 12.0, "window_minutes": 43200, "resets_at": soon}, "secondary": None}}}))
        self.send("Stop", program=("codex",), transcript_path=str(log))
        self.assertEqual(self.limits("codex"), [("30 d", 12)])

    def test_antigravity_states(self):
        load = importlib.machinery.SourceFileLoader("meerkait_hook", str(HOOK))
        hook = importlib.util.module_from_spec(importlib.util.spec_from_loader("meerkait_hook", load))
        load.exec_module(hook)
        hook.FOLDER, hook.parent = self.home / "meerkait", lambda name: 42
        hook.agy_asks = lambda conversation: conversation == "otazka"
        log = self.home / "t.jsonl"
        log.write_text(json.dumps({"type": "PLANNER_RESPONSE", "content": "Hotovo.", "tool_calls": [
            {"args": {"questions": json.dumps([{"question": "Čaj?"}])}}]}))

        def send(state, conversation="c", **more):
            hook.agy_update({"agent_state": state, "conversation_id": conversation, "transcript_path": str(log),
                             "cwd": "/x/projekt", **more})
            d = json.loads((self.home / "meerkait" / "agy-42.json").read_text())
            return d["state"], d["message"]

        self.assertEqual(send("idle")[0], "idle")
        self.assertEqual(send("working")[0], "working")
        self.assertEqual(send("tool_use")[0], "working")
        self.assertEqual(send("tool_use", tool_confirmation_pending=True), ("needs", "Čaj?"))
        self.assertEqual(send("idle"), ("done", "Hotovo."))
        self.assertEqual(send("idle"), ("done", "Hotovo."))
        self.assertEqual(send("idle", "ina")[0], "idle")
        self.assertEqual(send("tool_use", "otazka"), ("needs", "Čaj?"))
        self.assertEqual(send("error", "otazka")[0], "failed")

    def test_garbage(self):
        r = subprocess.run([HOOK], input="nie json", text=True, capture_output=True)
        self.assertEqual((r.returncode, r.stdout), (0, ""))

    def test_private(self):
        self.send("SessionStart")
        self.assertEqual((self.home / "meerkait").stat().st_mode & 0o777, 0o700)


unittest.main()
