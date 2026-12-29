<img src="icon.svg" width="96" alt="">

# MeerkAIt

Meerkats stand guard and call out when something happens. This one watches your AI.

A Cinnamon applet that shows which Claude Code, Antigravity CLI and Codex sessions are working, finished or waiting for you, so you do not have to keep checking the terminal.

![The list of sessions with usage limits](screenshot.png)

- **In the panel:** ✋ waiting for you, ✓ finished, ● working. Finished work disappears from the count once you look at it.
- **Notification with a sound** when a session finishes or asks something. Not when you are looking at it already.
- **One click** brings the right terminal window forward, in Ghostty also the right tab.
- **Usage limits** of all three programs and the time until they start again.
- **Quiet hours** without sound, or without notifications too.

![A notification](notification.png)

## Privacy

- Nothing leaves your computer. The applet has no network code, no account and no telemetry.
- States are kept in memory (`$XDG_RUNTIME_DIR/meerkait`), readable only by you, and disappear when you log out. They hold the title of the session and the beginning of its last message.
- It uses no tokens and never answers or approves anything for you.

## Install

You need Cinnamon on X11, Python 3 and `gettext`. Made and tested on Linux Mint 22.3 with Claude Code 2.1, Antigravity CLI 1.6 and Codex 0.180.

    git clone https://github.com/romanbaranovic/cinnamon-meerkait.git
    cd cinnamon-meerkait
    ./install.sh

Then add MeerkAIt in System Settings > Applets, and start your sessions again.

**Codex** runs new hooks only after you approve them: open it and type `/hooks`.

`./install.sh remove` takes everything away again.

## What it changes

The installer connects the programs you have. Your other settings stay, and the original files are kept next to them with the ending `.bak-meerkait`.

| Program | File | Change |
| --- | --- | --- |
| Claude Code | `~/.claude/settings.json` | adds hooks, wraps the status line command |
| Codex | `~/.codex/hooks.json` | adds hooks |
| Antigravity CLI | `~/.gemini/antigravity-cli/settings.json` | wraps the status line command |

A wrapped status line looks the same as before. MeerkAIt runs your command and reads the data that the program sends to it.

## Good to know

- **Antigravity needs a status line command** of your own (`statusLine` in its settings), because it has no hook for permission prompts. Without one it is not shown. Claude Code works without one, only its limits are missing.
- After you approve something in Claude Code or Codex, ✋ stays until the approved command ends. They do not report the approval itself.
- Limits are as fresh as the last answer in that program.
- One-off runs such as `claude -p` and `codex exec` are left out.
- The language follows your system. English and Slovak so far, translations go to `meerkait@romanbaranovic/po`.

## Tests

    cjs tests/sessions.test.js
    python3 tests/hook_test.py

## Thanks

Inspired by [SupaYatta](https://supayatta.com) for the Mac. This is an independent project, not connected with its author, nor with Anthropic, Google or OpenAI.

If MeerkAIt saves you a few clicks, you can [buy me a coffee](https://buymeacoffee.com/rombaran). ☕

## License

[MIT](LICENSE)
