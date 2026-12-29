#!/usr/bin/env python3
"""Connects MeerkAIt to Claude Code, Antigravity and Codex, or disconnects it with --remove.
Other settings stay as they are, the original files are kept with the ending .bak-meerkait."""
import json
import shutil
import sys
from pathlib import Path

HOME = Path.home()
COMMAND = str(HOME / ".local" / "bin" / "meerkait-hook")
REMOVE = "--remove" in sys.argv
CLAUDE = {"SessionStart": None, "UserPromptSubmit": None, "PermissionRequest": None,
          "PreToolUse": "AskUserQuestion|ExitPlanMode", "PostToolUse": None, "PostToolUseFailure": None,
          "Notification": None, "Stop": None, "StopFailure": None, "Interrupt": None, "SessionEnd": None}
CODEX = dict.fromkeys(("SessionStart", "UserPromptSubmit", "PermissionRequest", "PostToolUse", "Stop",
                       "Interrupt", "SessionEnd"))


def change(path, edit):
    settings = json.loads(path.read_text()) if path.exists() else {}
    before = json.dumps(settings)
    edit(settings)
    if json.dumps(settings) == before:
        return
    backup = path.with_name(path.name + ".bak-meerkait")
    if path.exists() and not backup.exists():
        shutil.copy2(path, backup)
    path.write_text(json.dumps(settings, indent=2, ensure_ascii=False) + "\n")


def hooks(events, command, timeout):
    def edit(settings):
        all_hooks = settings.setdefault("hooks", {})
        for event in list(all_hooks):
            all_hooks[event] = [g for g in all_hooks[event]
                                if not any(COMMAND in h.get("command", "") for h in g.get("hooks", []))]
            if not all_hooks[event]:
                del all_hooks[event]
        if REMOVE:
            return
        for event, matcher in events.items():
            hook = {"type": "command", "command": command, "timeout": timeout}
            if event != "SessionEnd":  # at the end nobody would wait for it
                hook["async"] = True
            all_hooks.setdefault(event, []).append({**({"matcher": matcher} if matcher else {}), "hooks": [hook]})
    return edit


def status_line(mode, program):
    def edit(settings):
        line = settings.get("statusLine") or {}
        command = line.get("command") or ""
        prefix = f"{COMMAND} {mode} "
        if command.startswith(prefix):
            command = command[len(prefix):]
        if command:
            line["command"] = command if REMOVE else prefix + command
        elif not REMOVE:
            print(f"{program} has no status line command, MeerkAIt reads from it (statusLine in settings.json).")
    return edit


def claude(settings):
    hooks(CLAUDE, COMMAND, 5)(settings)
    status_line("claude-status", "Claude Code")(settings)


if (HOME / ".claude").is_dir():
    change(HOME / ".claude" / "settings.json", claude)
if (HOME / ".codex").is_dir():
    change(HOME / ".codex" / "hooks.json", hooks(CODEX, COMMAND + " codex", 3))
    if not REMOVE:
        print("Codex: open it once and approve the hooks with /hooks.")
agy = HOME / ".gemini" / "antigravity-cli" / "settings.json"
if agy.exists():
    change(agy, status_line("agy", "Antigravity"))
print("Disconnected." if REMOVE else "Connected.")
