# CloudCode CLI v2.0

Autonomous Claude-Code-style terminal coding agent powered by CloudCode's **18 Free AI Models + Auto Failover** (`https://cloudcode-worker.fateless1985.workers.dev`). Zero npm dependencies — runs directly on **Ubuntu 18.04+** (auto-detects NVM Node 14+), macOS, and Windows.

## Quick Launch
```bash
# Ubuntu / Linux / macOS
"/home/aarav/Downloads/CloudCode/CloudCode CLI/cloudcode.sh"

# Hands-free auto mode with extra directory access
./cloudcode.sh --auto --add-dir /path/to/other/repo

# Continue last session or resume by ID/name
./cloudcode.sh --continue
./cloudcode.sh --resume my-feature --fork-session

# Multi-agent parallel swarm mode
./cloudcode.sh --auto --swarm "audit this codebase and write missing tests"
```

Windows:
```bat
cloudcode.bat --auto
```

## 20 Built-In Autonomous Tools
- **Files**: `read_file`, `write_file`, `edit_file`, `multi_edit`, `delete_file`
- **Navigation & Search**: `list_dir`, `tree_view`, `glob_files`, `grep_search`
- **Shell & Background Processes**: `run_command`, `bg_start`, `bg_status`, `bg_stop`
- **Git & Web**: `git_status`, `git_diff`, `web_fetch`
- **Planning, Memory & Subagents**: `todo_write`, `todo_list`, `memory_save`, `spawn_subagent`

## Permission Modes & Folder Access
- `default`: Read-only tools auto-run; writes/shell prompt `[y/a/A/d/N]`
- `acceptEdits`: File edits auto-run; shell/web calls prompt
- `plan`: Strict read-only mode (blocks writes & shell)
- `auto` (`--auto` / `--yolo`): Hands-free inside allowed directories
- `dontAsk`: Headless mode; only pre-allowlisted tools run
- **Folder boundaries**: Writes/reads outside your primary workspace require explicit `--add-dir`, `/add-dir`, or confirmation.

## Session Persistence, Checkpoints & `/rewind`
All sessions, JSONL transcripts, checkpoints, swarm boards, and project `MEMORY.md` auto-memory are saved under `~/.cloudcode-cli/projects/<project-hash>/`:
- `/sessions`, `/resume [id|idx|name]`, `/rename <name>`, `/branch [name]`
- `/rewind [turn]` or `/undo` — restore files + chat (`both`), `code` only, or `chat` only
- `/compact [focus]` — summarize older messages to save context
- `/export [file]` — export conversation to Markdown

## Multi-Agent `/swarm`
Run `/swarm [2|3|4] <goal>` (or `--swarm` from shell) to split a goal across concurrent Explorer, Implementer, and Verifier workers sharing a board under `~/.cloudcode-cli/projects/<slug>/swarms/`, followed by Coordinator synthesis.
