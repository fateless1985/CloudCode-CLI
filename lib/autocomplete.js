// CloudCode CLI v2.0 — Tab Autocomplete, Inline Closest-Command Ghost Hint & Fuzzy Suggestions
"use strict";

const { MODELS, EFFORT, C } = require("./config");
const { MODES } = require("./permissions");

const SLASH_COMMANDS = [
  { cmd: "/add-dir",     usage: "/add-dir <path>",        desc: "Grant folder access to extra directory" },
  { cmd: "/agents",      usage: "/agents",                desc: "List swarm runs & background tasks" },
  { cmd: "/auto",        usage: "/auto",                  desc: "Toggle hands-free auto mode" },
  { cmd: "/autocompact", usage: "/autocompact",           desc: "Toggle automatic context compaction" },
  { cmd: "/autoretry",   usage: "/autoretry",             desc: "Toggle multi-model auto-retry on AI failure/timeout" },
  { cmd: "/bg",          usage: "/bg [id|stop <id>]",     desc: "Inspect or stop background tasks" },
  { cmd: "/branch",      usage: "/branch [name]",         desc: "Fork current session into a branch" },
  { cmd: "/btw",         usage: "/btw <question>",        desc: "Ask a quick side question without altering context" },
  { cmd: "/bug",         usage: "/bug",                   desc: "Print diagnostic snapshot for bug reports" },
  { cmd: "/build",       usage: "/build [target]",        desc: "Auto-detect and run project build" },
  { cmd: "/cd",          usage: "/cd <path>",             desc: "Switch primary working directory" },
  { cmd: "/changelog",   usage: "/changelog",             desc: "Show CloudCode CLI recent highlights" },
  { cmd: "/clear",       usage: "/clear [name]",          desc: "Start a fresh session" },
  { cmd: "/color",       usage: "/color <theme>",         desc: "Set prompt bar accent color" },
  { cmd: "/commit",      usage: "/commit [hint]",         desc: "Draft conventional commit message & commit" },
  { cmd: "/compact",     usage: "/compact [focus]",       desc: "Summarize older turns to free context" },
  { cmd: "/config",      usage: "/config",                desc: "View saved CloudCode settings.json" },
  { cmd: "/connect",         usage: "/connect [port]",    desc: "Connect CLI to live CloudCode Desktop app (17615)" },
  { cmd: "/connect-blender", usage: "/connect-blender",   desc: "Connect CLI directly to live Blender bridge (9877/9876)" },
  { cmd: "/connect-roblox",  usage: "/connect-roblox",    desc: "Connect CLI directly to live Roblox Studio (StudioMCP)" },
  { cmd: "/context",     usage: "/context",               desc: "Show token & message breakdown of context" },
  { cmd: "/copy",        usage: "/copy [n]",              desc: "Copy last (or nth) AI response to clipboard" },
  { cmd: "/cost",        usage: "/cost",                  desc: "Alias for /stats ($0.00 Free AI)" },
  { cmd: "/diff",        usage: "/diff [file]",           desc: "Show git diff in workspace" },
  { cmd: "/dirs",        usage: "/dirs",                  desc: "Show primary & allowed directories" },
  { cmd: "/disconnect",  usage: "/disconnect",            desc: "Disconnect from CloudCode Desktop app" },
  { cmd: "/doctor",      usage: "/doctor",                desc: "Run CLI & worker health diagnostics" },
  { cmd: "/effort",      usage: "/effort <low..max>",     desc: "Set reasoning effort level" },
  { cmd: "/enhance",     usage: "/enhance <prompt>",      desc: "Enhance any rough prompt with Free AI" },
  { cmd: "/exit",        usage: "/exit",                  desc: "Exit CloudCode CLI" },
  { cmd: "/export",      usage: "/export [file.md]",      desc: "Export session to Markdown" },
  { cmd: "/fanout",      usage: "/fanout <1..8>",         desc: "Set number of parallel sub-agents to fan out" },
  { cmd: "/fast",        usage: "/fast",                  desc: "Toggle fast low-latency mode" },
  { cmd: "/find",        usage: "/find <glob>",           desc: "Find files by glob pattern" },
  { cmd: "/fix",         usage: "/fix [area]",            desc: "Run build/tests and auto-fix errors" },
  { cmd: "/forget",      usage: "/forget",                desc: "Clear saved auto-memory notes" },
  { cmd: "/git",         usage: "/git",                   desc: "Show git branch, status, and recent commits" },
  { cmd: "/grep",        usage: "/grep <pattern>",        desc: "Search text across workspace files" },
  { cmd: "/help",        usage: "/help",                  desc: "Show all commands & status" },
  { cmd: "/history",     usage: "/history",               desc: "Show recent prompts in this session" },
  { cmd: "/hooks",       usage: "/hooks",                 desc: "Inspect configured pre/post tool hooks" },
  { cmd: "/init",        usage: "/init",                  desc: "Generate starter CLOUDCODE.md" },
  { cmd: "/lint",        usage: "/lint [target]",         desc: "Run project linter or typechecker" },
  { cmd: "/ls",          usage: "/ls [dir]",              desc: "List files in workspace directory" },
  { cmd: "/mcp",         usage: "/mcp",                   desc: "List connected CloudCode Desktop MCP tools" },
  { cmd: "/memory",      usage: "/memory [add|view]",     desc: "View or append project auto-memory" },
  { cmd: "/mode",        usage: "/mode <mode>",           desc: "Switch permission mode" },
  { cmd: "/model",       usage: "/model <id>",            desc: "Switch active Free AI model" },
  { cmd: "/models",      usage: "/models",                desc: "List all 19 Free AI models" },
  { cmd: "/open",        usage: "/open [path]",           desc: "Open file or folder in OS Explorer" },
  { cmd: "/permissions", usage: "/permissions [allow|deny <rule>]", desc: "View or edit allow/deny rules" },
  { cmd: "/plan",        usage: "/plan [goal]",           desc: "Enter read-only planning mode" },
  { cmd: "/pr",          usage: "/pr [base]",             desc: "Draft Pull Request title & summary" },
  { cmd: "/quit",        usage: "/quit",                  desc: "Alias for /exit" },
  { cmd: "/read",        usage: "/read <file>",           desc: "Print file contents with line numbers" },
  { cmd: "/remember",    usage: "/remember <note>",       desc: "Save a preference or fact to memory" },
  { cmd: "/remove-dir",  usage: "/remove-dir <path>",     desc: "Revoke extra directory access" },
  { cmd: "/rename",      usage: "/rename <name>",         desc: "Rename current session" },
  { cmd: "/restart",     usage: "/restart",               desc: "Reload CloudCode CLI in-place without reopening terminal" },
  { cmd: "/retry",       usage: "/retry",                 desc: "Toggle multi-model auto-retry on AI failure/timeout" },
  { cmd: "/resume",      usage: "/resume <id|idx|name>",  desc: "Resume a previous session" },
  { cmd: "/review",      usage: "/review [path]",         desc: "AI code review of current git diff" },
  { cmd: "/rewind",      usage: "/rewind [turn]",         desc: "Restore code and/or chat checkpoint" },
  { cmd: "/run",         usage: "/run <command>",         desc: "Run a shell command directly" },
  { cmd: "/security",    usage: "/security [path]",       desc: "Audit workspace for secrets & vulnerabilities" },
  { cmd: "/sessions",    usage: "/sessions",              desc: "List saved sessions for workspace" },
  { cmd: "/sh",          usage: "/sh <command>",          desc: "Alias for /run" },
  { cmd: "/shortcuts",   usage: "/shortcuts",             desc: "Show keyboard shortcuts" },
  { cmd: "/skill",       usage: "/skill <name>",          desc: "Load a local CloudCode skill into context" },
  { cmd: "/skills",      usage: "/skills",                desc: "List all 42 local CloudCode skills" },
  { cmd: "/stats",       usage: "/stats",                 desc: "Show token usage & latency" },
  { cmd: "/status",      usage: "/status",                desc: "Show workspace, model, and session status" },
  { cmd: "/subtask",     usage: "/subtask <task>",        desc: "Run an isolated subagent task" },
  { cmd: "/swarm",       usage: "/swarm [2|3|4] <goal>",  desc: "Run parallel multi-agent swarm" },
  { cmd: "/test",        usage: "/test [target]",         desc: "Auto-detect and run project tests" },
  { cmd: "/theme",       usage: "/theme <name>",          desc: "Alias for /color" },
  { cmd: "/think",       usage: "/think",                 desc: "Toggle max deep-thinking effort" },
  { cmd: "/todo",        usage: "/todo <task>",           desc: "Add a task to session checklist" },
  { cmd: "/todos",       usage: "/todos",                 desc: "Show session task checklist" },
  { cmd: "/tree",        usage: "/tree [dir]",            desc: "Show workspace directory tree" },
  { cmd: "/trust",       usage: "/trust",                 desc: "List trusted workspace folders" },
  { cmd: "/undo",        usage: "/undo",                  desc: "Rewind last turn (code + chat)" },
  { cmd: "/usage",       usage: "/usage",                 desc: "Alias for /stats" },
  { cmd: "/version",     usage: "/version",               desc: "Show CloudCode CLI & Node version" },
  { cmd: "/workers",     usage: "/workers <1..8>",        desc: "Set number of parallel sub-agents to fan out" }
];

function levenshtein(a, b) {
  const s = String(a || "").toLowerCase();
  const t = String(b || "").toLowerCase();
  const m = s.length;
  const n = t.length;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

function getCompletions(line, state) {
  const raw = String(line || "");
  if (!raw.startsWith("/")) return { hits: [], sub: raw, bestMeta: null };

  // Argument-level completion when there is a space
  const spaceIdx = raw.indexOf(" ");
  if (spaceIdx !== -1) {
    const cmd = raw.slice(0, spaceIdx).toLowerCase();
    const argPart = raw.slice(spaceIdx + 1);
    let pool = [];
    if (cmd === "/model") pool = MODELS;
    else if (cmd === "/effort") pool = Object.keys(EFFORT);
    else if (cmd === "/mode") pool = MODES;
    else if (cmd === "/permissions") pool = ["allow ", "deny "];
    else if (cmd === "/memory") pool = ["view", "add "];
    else if (cmd === "/bg") {
      const ids = state && state.toolExec ? Array.from(state.toolExec.bgTasks.keys()) : [];
      pool = ["stop ", ...ids];
    }
    if (!pool.length) return { hits: [], sub: argPart, bestMeta: null };
    const hits = pool.filter((item) => item.toLowerCase().startsWith(argPart.toLowerCase()));
    const best = hits.length ? { cmd: `${cmd} ${hits[0]}`, desc: `Tab to complete (${hits.length} match${hits.length === 1 ? "" : "es"})` } : null;
    return { hits, sub: argPart, bestMeta: best };
  }

  // Command-level completion
  const lower = raw.toLowerCase();
  const prefixMatches = SLASH_COMMANDS.filter((c) => c.cmd.startsWith(lower));
  if (prefixMatches.length > 0) {
    return {
      hits: prefixMatches.map((c) => c.cmd),
      sub: raw,
      bestMeta: prefixMatches[0]
    };
  }

  // Fuzzy fallback if no direct prefix match
  const scored = SLASH_COMMANDS
    .map((c) => ({ item: c, dist: levenshtein(lower, c.cmd) }))
    .filter((x) => x.dist <= 3)
    .sort((a, b) => a.dist - b.dist);
  return {
    hits: scored.map((x) => x.item.cmd),
    sub: raw,
    bestMeta: scored.length ? scored[0].item : null
  };
}

function createCompleter(state) {
  return function completer(line) {
    const { hits, sub } = getCompletions(line, state);
    return [hits, sub];
  };
}

function suggestClosestCommand(inputCmd) {
  const target = String(inputCmd || "").trim().toLowerCase();
  if (!target.startsWith("/")) return null;
  let best = null;
  let bestDist = Infinity;
  for (const c of SLASH_COMMANDS) {
    const d = levenshtein(target, c.cmd);
    if (d < bestDist) {
      bestDist = d;
      best = c;
    }
  }
  return bestDist <= 3 ? best : null;
}

const ARG_MENUS = {
  "/model":   () => MODELS.map((m) => ({ cmd: `/model ${m}`, desc: "Switch active Free AI model" })),
  "/effort":  () => Object.keys(EFFORT).map((e) => ({ cmd: `/effort ${e}`, desc: `Set effort to ${e}` })),
  "/mode":    () => MODES.map((m) => ({ cmd: `/mode ${m}`, desc: `Switch permission mode to ${m}` })),
  "/color":   () => ["cyan", "blue", "purple", "green", "amber", "rose", "white"].map((c) => ({ cmd: `/color ${c}`, desc: `Prompt theme: ${c}` })),
  "/theme":   () => ["cyan", "blue", "purple", "green", "amber", "rose", "white"].map((c) => ({ cmd: `/theme ${c}`, desc: `Prompt theme: ${c}` })),
  "/workers": () => ["1", "2", "3", "4", "5", "6", "7", "8"].map((n) => ({ cmd: `/workers ${n}`, desc: `Fan out ${n} parallel sub-agent${n === "1" ? "" : "s"}` })),
  "/fanout":  () => ["1", "2", "3", "4", "5", "6", "7", "8"].map((n) => ({ cmd: `/fanout ${n}`, desc: `Fan out ${n} parallel sub-agent${n === "1" ? "" : "s"}` }))
};

function getMatchingSlashItems(line) {
  const raw = String(line || "");
  if (!raw.startsWith("/")) return [];
  const spaceIdx = raw.indexOf(" ");
  if (spaceIdx !== -1) {
    const base = raw.slice(0, spaceIdx).toLowerCase();
    const argPart = raw.slice(spaceIdx + 1).toLowerCase();
    if (!ARG_MENUS[base]) return [];
    const pool = ARG_MENUS[base]();
    if (!argPart) return pool;
    const prefix = pool.filter((x) => x.cmd.toLowerCase().includes(argPart));
    return prefix;
  }
  const lower = raw.trim().toLowerCase();
  const sorted = SLASH_COMMANDS.slice().sort((a, b) => a.cmd.localeCompare(b.cmd));
  const prefix = sorted.filter((c) => c.cmd.startsWith(lower));
  if (prefix.length > 0) return prefix;
  return sorted
    .map((c) => ({ item: c, dist: levenshtein(lower, c.cmd) }))
    .filter((x) => x.dist <= 3)
    .sort((a, b) => a.dist - b.dist)
    .map((x) => x.item);
}

function attachGhostHint(rl, state, opts) {
  if (!rl || !process.stdin.isTTY || !process.stdout.isTTY) return;
  const getStatusLine = opts && opts.getStatusLine ? opts.getStatusLine : () => "";
  const isWaiting = opts && opts.isWaiting ? opts.isWaiting : () => true;
  const MAX_VISIBLE = 10;
  let menuOpen = false;
  let selectedIdx = 0;
  let currentMatches = [];
  let lastRenderedLines = 0;

  const clearBelowDivider = () => {
    if (!lastRenderedLines) return;
    const col = 3 + (rl ? rl.cursor : 0);
    let out = "\x1b[2B\r";
    for (let i = 0; i < lastRenderedLines; i++) {
      out += "\x1b[2K" + (i < lastRenderedLines - 1 ? "\x1b[1B\r" : "");
    }
    out += `\x1b[${lastRenderedLines + 1}A\x1b[${col}G`;
    process.stdout.write(out);
    lastRenderedLines = 0;
  };

  const renderStatusBelow = () => {
    clearBelowDivider();
    const status = getStatusLine();
    if (status) {
      const cols = Math.max(60, ((process.stdout && process.stdout.columns) || 100) - 1);
      const rule = `${C.dim}${"─".repeat(cols)}${C.reset}`;
      const col = 3 + (rl ? rl.cursor : 0);
      process.stdout.write(`\x1b[1B\r\x1b[2K${rule}\x1b[1B\r\x1b[2K${status}\x1b[2A\x1b[${col}G`);
      lastRenderedLines = 1;
    }
  };

  const renderMenu = () => {
    const matches = currentMatches;
    if (!matches.length) {
      menuOpen = false;
      renderStatusBelow();
      return;
    }
    menuOpen = true;
    if (selectedIdx >= matches.length) selectedIdx = 0;
    if (selectedIdx < 0) selectedIdx = matches.length - 1;

    const start = Math.max(0, Math.min(selectedIdx - Math.floor(MAX_VISIBLE / 2), Math.max(0, matches.length - MAX_VISIBLE)));
    const slice = matches.slice(start, start + MAX_VISIBLE);
    const remaining = matches.length - (start + slice.length);
    const hi = "\x1b[38;5;111m";
    const lines = [];

    for (let i = 0; i < slice.length; i++) {
      const item = slice[i];
      const isSel = (start + i) === selectedIdx;
      const cmdCol = item.cmd.padEnd(28, " ");
      if (isSel) {
        lines.push(`  ${hi}${C.bold}❯ ${cmdCol}${C.reset}${hi}${item.desc}${C.reset}`);
      } else {
        lines.push(`    ${C.dim}${cmdCol}${item.desc}${C.reset}`);
      }
    }
    if (remaining > 0) {
      lines.push(`    ${C.dim}↓ ${remaining} more${C.reset}`);
    }

    const totalClear = Math.max(lastRenderedLines, lines.length);
    const cols = Math.max(60, ((process.stdout && process.stdout.columns) || 100) - 1);
    const rule = `${C.dim}${"─".repeat(cols)}${C.reset}`;
    const col = 3 + (rl ? rl.cursor : 0);
    // Reserve space if needed, then draw downward using \x1b[1B (never scrolls) and return exact lines up
    let out = `\x1b[1B\r\x1b[2K${rule}\x1b[1B\r`;
    for (let i = 0; i < totalClear; i++) {
      out += "\x1b[2K" + (lines[i] || "");
      if (i < totalClear - 1) out += "\x1b[1B\r";
    }
    out += `\x1b[${totalClear + 1}A\x1b[${col}G`;
    process.stdout.write(out);
    lastRenderedLines = lines.length;
  };

  process.stdin.on("keypress", (_str, key) => {
    if (!isWaiting()) return;
    if (menuOpen && key && (key.name === "down" || key.name === "up")) {
      selectedIdx += key.name === "down" ? 1 : -1;
      setImmediate(() => renderMenu());
      return;
    }
    if (menuOpen && key && key.name === "tab" && !key.shift && currentMatches[selectedIdx]) {
      const chosen = currentMatches[selectedIdx].cmd;
      setImmediate(() => {
        rl.line = chosen;
        rl.cursor = chosen.length;
        rl._refreshLine();
        currentMatches = getMatchingSlashItems(chosen);
        selectedIdx = 0;
        renderMenu();
      });
      return;
    }
    if (key && key.name === "return") {
      clearBelowDivider();
      menuOpen = false;
      currentMatches = [];
      return;
    }
    setImmediate(() => {
      if (!isWaiting()) return;
      const line = String(rl.line || "");
      const matches = getMatchingSlashItems(line);
      if (line.startsWith("/") && matches.length > 0) {
        currentMatches = matches;
        selectedIdx = 0;
        renderMenu();
      } else {
        if (menuOpen) {
          menuOpen = false;
          currentMatches = [];
          renderStatusBelow();
        }
      }
    });
  });

  return { clearBelowDivider, renderStatusBelow };
}

module.exports = {
  SLASH_COMMANDS,
  getCompletions,
  createCompleter,
  suggestClosestCommand,
  attachGhostHint
};
