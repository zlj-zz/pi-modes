# pi-modes — Mode switching for pi

Five agent modes inspired by Claude Code.

## Modes

| Mode | Icon | Behavior | Tools |
|------|------|----------|-------|
| **Manual** | ⊘ | Full tools, confirms EACH tool call | All (with confirm) |
| **Edit** | ✎ | Full access, no planning | All |
| **Plan** | ☷ | Read-only analysis, creates numbered plans | Read + bash (safe only) |
| **Auto** | ↻ | Smart: simple tasks → do it; complex → plan first | All |
| **Ask** | ? | Pure Q&A, answers without tools | None |

## Commands

| Command | Shortcut | Description |
|---------|----------|-------------|
| `/mode` | `Ctrl+Alt+M` | Cycle: manual → edit → plan → auto → ask |
| `/mode auto` | — | Switch to Auto |
| `/mode plan` | — | Switch to Plan |
| `/mode edit` | — | Switch to Edit |
| `/mode manual` | — | Switch to Manual |
| `/mode ask` | — | Switch to Ask |
| `/auto` `/plan` `/edit` `/manual` `/ask` | — | Convenience sub-commands |

## How it works

### Auto mode (default)
1. User asks something
2. Agent decides:
   - Simple? → Just do it
   - Complex? → Creates a numbered plan under "Plan:" header
3. The agent outputs a numbered plan under `Plan:` header and prompts: **Execute / Refine / Stay**
4. Confirmed → agent executes with `[DONE:n]` tracking

### Plan mode
1. All write/edit tools disabled
2. Bash restricted to read-only commands (enforced in every run, including `-p`/subagent); `questionnaire` tool added for clarifying questions (if installed)
3. Agent analyzes and creates a plan, then prompts:
   - **Execute the plan** → switches to Edit mode and starts execution
   - **Refine the plan** → opens editor to adjust steps, agent re-plans
   - **Stay in plan mode** → plan is dropped (it stays in the transcript), so the next plan is detected cleanly

### Edit mode
1. Full tools available
2. No planning overhead
3. Agent jumps straight into action

### Manual mode
1. All tools available
2. Before EACH tool call → confirm dialog appears
3. Options: Allow once / Always in this session / Block
4. Allowlist resets on mode switch

### Ask mode
1. All tool calls blocked
2. Agent answers from knowledge only
3. Fast, no tool overhead

## Install

```bash
pi install git:github.com/zlj-zz/pi-modes
```

Or from local:

```bash
pi install ../pi-modes
```

## Safety Guard (built-in)

pi-modes ships with the danger guard formerly published as `pi-danger-guard` — an always-on safety net that works alongside the modes:

| Level | Bash | File |
|-------|------|------|
| **warn** | ⚡ Notify but allow | ⚡ Notify but allow |
| **confirm** | ⚠️ Prompt for confirmation | ⚠️ Prompt for confirmation |
| **block** | 🚫 Block immediately | 🚫 Block immediately |

- **Block**: `rm -rf /`, raw disk writes, format filesystems, fork bombs, `.env*`, SSH keys, credentials files
- **Confirm**: `rm`, `sudo`, `chmod 777`, `git push --force`, `git reset --hard`, `curl | sh`, `kill`, lock files, `.git/`
- **Warn**: `npm install`, `pip install`, `brew install`, `git rebase`

### Mode integration

- **manual** — confirm prompts skipped (pi-modes already confirms every tool call); block/warn still apply
- **plan** — no prompts (plan mode already blocks edit/write and destructive bash); block still applies
- **auto / edit / ask** — full guard behavior

### Agent-file protection

Pattern rules match *text*, not targets — so if you demote `rm` to `warn` in the
config, an `rm` aimed at a file the agent itself wrote/edited this session would
pass silently. To close that gap, commands that would destroy the agent's own
session files always prompt (`rm` of those paths, `git checkout` / `git restore`
reverting them, `git clean -f` deleting untracked new files) — even with `rm`
demoted. Hard blocks (`rm -rf /`, disk writes…) are never turned into dialogs.

`kill` is handled the same way, inverted: signalling a process the agent
itself spawned this session (checked via the ppid chain back to pi) is
routine cleanup and runs silently, while unowned PIDs, `pkill` / `killall`,
process groups and shell-expanded targets (`kill $PID`) still prompt.

[17 more lines in file. Use offset=90 to continue.]

### Config

Add rules on top of the defaults with `~/.config/agent-hud/danger-guard.jsonc` (path kept for backward compatibility with `pi-danger-guard`). `bashRules` is **merged**: the built-in block rules come first, then yours, then the built-in confirm/warn rules. A custom rule can therefore demote `sudo` or `rm`, but it can never turn a hard block (`rm -rf /`, raw disk writes) into a prompt:

```jsonc
{
  "sessionAllowlist": true,
  "bashRules": [
    // merged between the built-in block and confirm/warn rules
  ],
  "protectedPaths": [
    // add custom paths
  ]
}
```
