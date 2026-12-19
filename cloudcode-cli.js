#!/usr/bin/env node
// CloudCode CLI v2.0 — Autonomous Terminal Coding Agent powered by Free AI Models
// Zero external npm dependencies (Node.js 14+ built-ins only; verified on Ubuntu 18.04 Node 16.20.2).
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const https = require("https");
const readline = require("readline");
const { execSync } = require("child_process");

const {
  VERSION,
  WORKER_URL,
  WORKER_SECRET,
  MODELS,
  EFFORT,
  C,
  getConfigRoot,
  getProjectPaths,
  ensureDir,
  loadSettings,
  saveSettings,
  loadProjectContext
} = require("./lib/config");
const { ApiClient } = require("./lib/api");
const { PermissionManager, MODES } = require("./lib/permissions");
const { SessionManager } = require("./lib/sessions");
const { TOOL_SCHEMAS, ToolExecutor } = require("./lib/tools");
const { runSwarm } = require("./lib/swarm");
const { createCompleter, suggestClosestCommand, attachGhostHint } = require("./lib/autocomplete");
const { handleExtraCommand } = require("./lib/extra-commands");

function parseCliArgs(argv) {
  const opts = {
    help: false,
    version: false,
    model: null,
    effort: null,
    continueSession: false,
    resume: null,
    forkSession: false,
    name: "",
    addDirs: [],
    permissionMode: null,
    printMode: false,
    outputFormat: "text",
    maxTurns: 12,
    noPersist: false,
    swarm: false,
    swarmWorkers: 3,
    promptArgs: []
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-h" || a === "--help") opts.help = true;
    else if (a === "-v" || a === "--version") opts.version = true;
    else if (a === "-m" || a === "--model") opts.model = argv[++i] || "auto";
    else if (a === "--effort") opts.effort = (argv[++i] || "med").toLowerCase();
    else if (a === "-c" || a === "--continue") opts.continueSession = true;
    else if (a === "-r" || a === "--resume") opts.resume = argv[i + 1] && !argv[i + 1].startsWith("-") ? argv[++i] : "";
    else if (a === "--fork-session") opts.forkSession = true;
    else if (a === "-n" || a === "--name") opts.name = argv[++i] || "";
    else if (a === "--add-dir") {
      if (argv[i + 1]) opts.addDirs.push(argv[++i]);
    } else if (a === "--permission-mode") opts.permissionMode = argv[++i] || "default";
    else if (a === "--plan") opts.permissionMode = "plan";
    else if (a === "--auto" || a === "--yolo" || a === "--dangerously-skip-permissions") opts.permissionMode = "auto";
    else if (a === "-p" || a === "--print") opts.printMode = true;
    else if (a === "--output-format") opts.outputFormat = (argv[++i] || "text").toLowerCase();
    else if (a === "--max-turns") opts.maxTurns = Math.max(1, Number(argv[++i] || 12));
    else if (a === "--no-session-persistence") opts.noPersist = true;
    else if (a === "--swarm") opts.swarm = true;
    else if (a === "--workers") opts.swarmWorkers = Math.min(4, Math.max(2, Number(argv[++i] || 3)));
    else opts.promptArgs.push(a);
  }
  return opts;
}

function printCliUsage() {
  console.log(`CloudCode CLI v${VERSION} — Autonomous Free-AI Terminal Agent

Usage:
  cloudcode [options] [prompt...]

Options:
  -m, --model <id>              Select Free AI model (default: auto)
      --effort <lvl>            low | med | high | xhigh | max
  -c, --continue                Continue most recent session for this directory
  -r, --resume [id|idx|name]    Resume a saved session
      --fork-session            Fork when resuming or continuing
  -n, --name <name>             Name the session
      --add-dir <path>          Grant folder access to additional directories (repeatable)
      --permission-mode <mode>  default | acceptEdits | plan | auto | dontAsk
      --plan                    Shortcut for --permission-mode plan (read-only)
      --auto, --yolo            Shortcut for --permission-mode auto (hands-free)
  -p, --print                   Run one prompt non-interactively and exit
      --output-format <fmt>     text (default) or json (for --print)
      --max-turns <n>           Max autonomous tool steps per turn (default: 12)
      --no-session-persistence  Do not save transcript/checkpoints to disk
      --swarm                   Run prompt with multi-agent /swarm coordinator + workers
      --workers <n>             Number of swarm workers (2-4, default: 3)
  -v, --version                 Print version
  -h, --help                    Show this help
`);
}

function getTermWidth() {
  const cols = (process.stdout && process.stdout.columns) ? process.stdout.columns : 100;
  return Math.max(60, cols - 1);
}

function stripAnsi(s) {
  return String(s || "").replace(/\x1b\[[0-9;]*m/g, "");
}

function printStartupBanner(state) {
  // Set terminal tab title
  if (process.stdout.isTTY) process.stdout.write("\x1b]0;CloudCode\x07");

  const wht = "\x1b[38;5;255m";
  const lgr = "\x1b[38;5;250m";
  const dgr = "\x1b[38;5;244m";
  const cfgPath = path.join(getConfigRoot(), "settings.json").replace(os.homedir(), "~");

  // White cloud mascot with soft gray shading (3 lines tall)
  const art = [
    `  ${wht}   ▄▄▄▄▄   ${C.reset}`,
    `  ${wht}▄████${lgr}███${wht}█▄ ${C.reset}`,
    `  ${lgr}▀${dgr}▀▀▀▀▀▀▀▀${lgr}▀ ${C.reset}`
  ];

  const info = [
    `${C.bold}CloudCode${C.reset} ${C.dim}v${VERSION}${C.reset}`,
    `${C.dim}${state.model} · Free AI Gateway${C.reset}`,
    `${C.dim}${state.permMgr.primaryDir}${C.reset}`
  ];

  for (let i = 0; i < 3; i++) {
    console.log(`${art[i]} ${info[i]}`);
  }
  console.log(`${C.dim}│ Using ${state.model} (from ${cfgPath}) · /model · /help${C.reset}`);
}

async function promptTrustFolder(rl, initialDir) {
  let targetDir = path.resolve(initialDir);
  const w = Math.min(78, getTermWidth() - 2);
  const top = `${C.dim}╭${"─".repeat(w)}╮${C.reset}`;
  const bot = `${C.dim}╰${"─".repeat(w)}╯${C.reset}`;

  while (true) {
    console.log("");
    console.log(top);
    console.log(`  ${C.bold}Do you trust the files in this folder?${C.reset}`);
    console.log(`  ${C.cyan}${targetDir}${C.reset}`);
    console.log("");
    console.log(`  ${C.dim}CloudCode may read, edit, and run commands in this workspace.${C.reset}`);
    console.log("");
    console.log(`  ${C.green}${C.bold}1.${C.reset} Yes, trust this folder`);
    console.log(`  ${C.yellow}${C.bold}2.${C.reset} Select a different folder`);
    console.log(`  ${C.dim}3. No, exit${C.reset}`);
    console.log(bot);

    const ans = (await askLine(rl, `${C.bold}❯${C.reset} Choose [1/2/3] (default 1): `)).trim();
    if (!ans || ans === "1" || ans.toLowerCase() === "y" || ans.toLowerCase() === "yes") {
      const s = loadSettings();
      const list = Array.isArray(s.trustedFolders) ? s.trustedFolders : [];
      if (!list.includes(targetDir)) {
        list.push(targetDir);
        s.trustedFolders = list;
        saveSettings(s);
      }
      return targetDir;
    }
    if (ans === "2") {
      const picked = (await askLine(rl, `${C.bold}❯${C.reset} Enter folder path: `)).trim().replace(/^["']|["']$/g, "");
      if (picked && fs.existsSync(picked) && fs.statSync(picked).isDirectory()) {
        targetDir = path.resolve(picked);
        continue;
      }
      console.log(`${C.red}[!] Folder not found: ${picked || "(empty)"}${C.reset}`);
      continue;
    }
    if (ans === "3" || ans.toLowerCase() === "n" || ans.toLowerCase() === "no") {
      return null;
    }
  }
}

function formatModeBadge(mode) {
  if (mode === "auto") return `${C.yellow}${C.bold}▸▸ auto mode on${C.reset} ${C.dim}(shift+tab to cycle)${C.reset}`;
  if (mode === "plan") return `${C.cyan}${C.bold}▸▸ plan mode (read-only)${C.reset} ${C.dim}(shift+tab to cycle)${C.reset}`;
  if (mode === "acceptEdits") return `${C.green}${C.bold}▸▸ accept edits on${C.reset} ${C.dim}(shift+tab to cycle)${C.reset}`;
  if (mode === "dontAsk") return `${C.magenta}${C.bold}▸▸ dontAsk mode${C.reset} ${C.dim}(shift+tab to cycle)${C.reset}`;
  return `${C.dim}▸▸ default mode (shift+tab to cycle)${C.reset}`;
}

function formatStatusLine(state) {
  const w = getTermWidth();
  const agents = state.swarmWorkers || 3;
  const badges = [];
  if (state.desktopBridge && state.desktopBridge.connected) badges.push(`Desktop(${state.desktopBridge.tools.length})`);
  if (state.robloxBridge && state.robloxBridge.connected) badges.push(`Roblox(${state.robloxBridge.tools.length})`);
  if (state.blenderBridge && state.blenderBridge.connected) badges.push(`Blender(${state.blenderBridge.tools.length})`);
  const mcpBadge = badges.length ? ` ${C.green}· ● ${badges.join(" + ")}${C.reset}` : "";
  const agentInfo = ` ${C.dim}· ← ${agents} agent${agents === 1 ? "" : "s"}${C.reset}${mcpBadge}`;
  const left = `  ${formatModeBadge(state.permMgr.mode)}${agentInfo}`;
  const right = `${C.dim}● ${state.effort} · /effort${C.reset}  `;
  const gap = Math.max(2, w - stripAnsi(left).length - stripAnsi(right).length);
  return `${left}${" ".repeat(gap)}${right}`;
}

function renderBottomChrome(state, rl) {
  if (!process.stdout.isTTY) return;
  const w = getTermWidth();
  // Never draw bottom chrome over multi-line wrapped input (prevents duplicate lines)
  if (rl && (3 + String(rl.line || "").length) >= w) return;
  const rule = `${C.dim}${"─".repeat(w)}${C.reset}`;
  const status = formatStatusLine(state);
  const col = 3 + (rl ? rl.cursor : 0);
  // Use \x1b[1B (cursor down, never scrolls) + explicit column restore so zero duplicate lines ever appear
  process.stdout.write(`\x1b[1B\r\x1b[2K${rule}\x1b[1B\r\x1b[2K${status}\x1b[2A\x1b[${col}G`);
}

function renderTopDivider() {
  if (!process.stdout.isTTY) return;
  const w = getTermWidth();
  console.log(`${C.dim}${"─".repeat(w)}${C.reset}`);
}

function printInteractiveHelp(state) {
  console.log(`${C.cyan}${C.bold}
  =====================================================================
    CLOUDCODE CLI v${VERSION}  |  Autonomous Free-AI Coding Agent
  =====================================================================${C.reset}
  ${C.dim}Workspace : ${state.permMgr.primaryDir}  (+${state.permMgr.listDirs().length - 1} extra dir)
  Session   : ${state.sessionMgr.sessionId || "ephemeral"} (${state.sessionMgr.sessionName || "untitled"})
  Model     : ${state.model}  |  Effort: ${state.effort}  |  Mode: ${state.permMgr.mode}${C.reset}

  ${C.bold}Core Commands:${C.reset}
    /models              /model <id>         /effort <low..max>
    /mode <mode>         /auto               /plan
  ${C.bold}Sessions & Checkpoints:${C.reset}
    /sessions            /resume <id|idx>    /rename <name>      /branch [name]
    /rewind [turn]       /undo               /compact [focus]    /export [file]
    /clear
  ${C.bold}Folders & Permissions:${C.reset}
    /dirs                /add-dir <path>     /remove-dir <path>  /cd <path>
    /permissions [allow|deny <rule>]
  ${C.bold}Memory, Agents & Swarm:${C.reset}
    /init                /memory [add|view]  /todos              /diff
    /bg [id|stop <id>]   /subtask <task>     /swarm [n] <goal>   /agents
    /stats (/cost)       /doctor             /help               /exit
`);
}

function askLine(rl, text) {
  return new Promise((resolve) => {
    if (!rl) return resolve("");
    rl.question(text, (ans) => resolve(String(ans || "").trim()));
  });
}

function testWorkerReachable() {
  return new Promise((resolve) => {
    const modelsUrl = WORKER_URL.replace(/\/chat\/completions$/, "/models");
    const u = new URL(modelsUrl);
    const req = https.get({
      hostname: u.hostname,
      port: u.port || 443,
      path: u.pathname + u.search,
      headers: { "X-CloudCode-Secret": WORKER_SECRET },
      timeout: 8000
    }, (res) => {
      res.resume();
      resolve({ ok: res.statusCode === 200, status: res.statusCode, url: modelsUrl });
    });
    req.on("timeout", () => { req.destroy(); resolve({ ok: false, status: 0, url: modelsUrl, err: "timeout" }); });
    req.on("error", (e) => resolve({ ok: false, status: 0, url: modelsUrl, err: e.message }));
  });
}

function buildSystemPrompt(state) {
  const eff = EFFORT[state.effort] || EFFORT.med;
  const dirs = state.permMgr.listDirs().join(", ");
  const ctx = loadProjectContext(state.permMgr.primaryDir);
  const modeNote = state.permMgr.mode === "plan"
    ? "CURRENT MODE IS PLAN (READ-ONLY): Inspect and propose a clean plan without trying to modify files."
    : `Permission mode is "${state.permMgr.mode}". Allowed directories: ${dirs}.`;

  return [
    `You are CloudCode CLI v${VERSION}, an autonomous terminal coding agent running on ${process.platform} (${os.release()}).`,
    `Primary Working Directory: ${state.permMgr.primaryDir}`,
    modeNote,
    "Available tools include read_file, write_file, edit_file, multi_edit, delete_file, list_dir, tree_view, glob_files, grep_search, run_command, bg_start, bg_status, bg_stop, git_status, git_diff, web_fetch, todo_write, todo_list, list_skills, read_skill, memory_save, and spawn_subagent.",
    "SKILLS PROTOCOL: Whenever working on Roblox Luau, UI, VFX, 3D modeling, Blender, or complex workflows, call list_skills first to find relevant CloudCode skills and read_skill to load them before coding.",
    "Always inspect relevant files before editing, keep edits clean and verified, and save important user preferences or project facts with memory_save when appropriate.",
    "CRITICAL EXECUTION RULE: NEVER end a turn by only announcing what you are about to do (e.g. 'Now let me create the HTML file...'). If files still need to be created or edited, IMMEDIATELY emit the write_file/edit_file/run_command tool_calls in the SAME response until the entire task is 100% complete.",
    eff.hint,
    ctx ? `\n--- Loaded Instructions & Auto-Memory ---\n${ctx}` : ""
  ].filter(Boolean).join("\n");
}

function getApiMessages(sessionMessages) {
  return sessionMessages.slice(-28).map((m) => {
    const clean = { role: m.role, content: m.content || "" };
    if (Array.isArray(m.tool_calls)) clean.tool_calls = m.tool_calls;
    if (m.tool_call_id) clean.tool_call_id = m.tool_call_id;
    return clean;
  });
}

async function runAgentTurn(state, rl, userPrompt, quietJson) {
  state.sessionMgr.beginTurn(userPrompt);
  state.sessionMgr.appendMessage({ role: "user", content: userPrompt });

  const eff = EFFORT[state.effort] || EFFORT.med;
  const sysPrompt = buildSystemPrompt(state);
  const localSchemas = state.toolExec.getSchemas(state.permMgr.mode === "plan");
  const toSchemas = (bridge) => (bridge && bridge.connected && Array.isArray(bridge.tools))
    ? bridge.tools.map((t) => ({
        type: "function",
        function: { name: t.name, description: t.description || "Live MCP tool", parameters: t.inputSchema || { type: "object", properties: {} } }
      }))
    : [];
  const desktopSchemas = toSchemas(state.desktopBridge);
  const robloxSchemas = toSchemas(state.robloxBridge);
  const blenderSchemas = toSchemas(state.blenderBridge);
  const desktopToolNames = new Set(desktopSchemas.map((s) => s.function.name));
  const robloxToolNames = new Set(robloxSchemas.map((s) => s.function.name));
  const blenderToolNames = new Set(blenderSchemas.map((s) => s.function.name));
  const schemas = localSchemas.concat(desktopSchemas, robloxSchemas, blenderSchemas);
  let finalReply = "";
  let modelUsed = state.model;
  let nudges = 0;

  try {
    for (let step = 0; step < state.maxTurns; step++) {
      if (!quietJson) {
        process.stdout.write(`${C.dim}[..] ${state.model} (${state.effort} · ${state.permMgr.mode})...${C.reset}\r`);
      }

      const resp = await state.api.postChat({
        model: state.model,
        max_tokens: eff.maxTokens,
        temperature: eff.temp,
        messages: [{ role: "system", content: sysPrompt }, ...getApiMessages(state.sessionMgr.messages)],
        tools: schemas,
        tool_choice: "auto"
      });

      if (!quietJson) process.stdout.write("                                                              \r");

      if (resp.status !== 200 || !resp.json || !resp.json.choices) {
        const errMsg = `HTTP ${resp.status}: ${JSON.stringify(resp.json || {})}`;
        if (!quietJson) console.error(`${C.red}[ERR] ${errMsg}${C.reset}\n`);
        return { ok: false, error: errMsg };
      }

      modelUsed = resp.used || state.model;
      if (resp.fallbackFrom && !quietJson) {
        console.log(`${C.yellow}[FAILOVER] ${resp.fallbackFrom} unavailable -> switched to ${modelUsed}${C.reset}`);
      }

      const msg = resp.json.choices[0].message || {};
      const toolCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];

      if (toolCalls.length > 0) {
        state.sessionMgr.appendMessage({ role: "assistant", content: msg.content || "", tool_calls: toolCalls });
        if (msg.content && !quietJson) console.log(`${C.dim}${msg.content}${C.reset}`);
        for (const tc of toolCalls) {
          const fn = tc.function && tc.function.name;
          const fArgs = tc.function && tc.function.arguments;
          if (!quietJson) {
            console.log(`${C.cyan}[TOOL] ${fn}${C.reset} ${C.dim}${String(fArgs || "{}").slice(0, 120)}${C.reset}`);
          }
          let result;
          let parsedArgs = {};
          try { parsedArgs = typeof fArgs === "string" ? JSON.parse(fArgs || "{}") : (fArgs || {}); } catch (_) {}
          if (desktopToolNames.has(fn) && state.desktopBridge && state.desktopBridge.connected) {
            result = await state.desktopBridge.callTool(fn, parsedArgs);
          } else if (robloxToolNames.has(fn) && state.robloxBridge && state.robloxBridge.connected) {
            result = await state.robloxBridge.callTool(fn, parsedArgs);
          } else if (blenderToolNames.has(fn) && state.blenderBridge && state.blenderBridge.connected) {
            result = await state.blenderBridge.callTool(fn, parsedArgs);
          } else {
            result = await state.toolExec.execute(rl, fn, fArgs);
          }
          if (!quietJson) {
            const firstLine = String(result).split("\n")[0].slice(0, 110);
            console.log(`${C.green}[RES]${C.reset} ${C.dim}${firstLine}${C.reset}`);
          }
          state.sessionMgr.appendMessage({ role: "tool", tool_call_id: tc.id, content: String(result) });
        }
        continue;
      }

      finalReply = (msg.content || msg.reasoning_content || msg.reasoning || "").trim();
      state.sessionMgr.appendMessage({ role: "assistant", content: finalReply });

      // Auto-continue if model only narrated its next step without emitting tool_calls
      const looksLikeIncompleteNarration =
        step < state.maxTurns - 1 &&
        nudges < 2 &&
        finalReply.length > 0 &&
        finalReply.length < 280 &&
        /\b(now let me|let me now|next,?\s*i(?:'ll| will)|i(?:'ll| will) now|going to create|let's create|now i(?:'ll| will))\b/i.test(finalReply);

      if (looksLikeIncompleteNarration) {
        nudges++;
        if (!quietJson) console.log(`${C.dim}${finalReply}${C.reset}`);
        state.sessionMgr.appendMessage({
          role: "user",
          content: "Do not stop to narrate — immediately call the required tools (write_file, edit_file, etc.) now to finish the task."
        });
        continue;
      }
      if (!quietJson) {
        console.log(`\n${C.bold}${C.cyan}[CloudCode · ${modelUsed}]${C.reset}\n${finalReply}\n`);
      }
      return { ok: true, model: modelUsed, reply: finalReply };
    }

    if (!quietJson) console.log(`${C.yellow}[!] Reached max turns (${state.maxTurns}).${C.reset}\n`);
    return { ok: true, model: modelUsed, reply: finalReply || "(reached max turns)" };
  } finally {
    state.sessionMgr.commitTurn();
  }
}

async function handleCompact(state, focus) {
  if (state.sessionMgr.messages.length < 6) {
    console.log(`${C.dim}[*] Conversation is already short (${state.sessionMgr.messages.length} msgs).${C.reset}\n`);
    return;
  }
  console.log(`${C.dim}[..] Compacting conversation...${C.reset}`);
  const keepTail = state.sessionMgr.messages.slice(-4);
  const older = state.sessionMgr.messages.slice(0, -4).map((m) => `${m.role}: ${String(m.content || "").slice(0, 600)}`).join("\n");
  const resp = await state.api.postChat({
    model: state.model,
    max_tokens: 900,
    temperature: 0.2,
    messages: [
      { role: "system", content: "Summarize this coding conversation into crisp bullet points preserving file paths, decisions, and open tasks." },
      { role: "user", content: `${focus ? "Focus: " + focus + "\n\n" : ""}${older.slice(-14000)}` }
    ]
  });
  if (resp.status === 200 && resp.json && resp.json.choices) {
    const summary = resp.json.choices[0].message.content || "";
    state.sessionMgr.replaceMessages([{ role: "assistant", content: `[COMPACTED CONTEXT]\n${summary}` }, ...keepTail]);
    console.log(`${C.green}[OK] Compacted context down to ${state.sessionMgr.messages.length} messages.${C.reset}\n`);
  } else {
    console.log(`${C.red}[!] Compact failed (HTTP ${resp.status}).${C.reset}\n`);
  }
}

async function handleSlashCommand(state, rl, line) {
  const parts = line.split(/\s+/);
  const cmd = parts[0].toLowerCase();
  const rest = line.slice(cmd.length).trim();

  if (cmd === "/exit" || cmd === "/quit") {
    rl.close();
    return "EXIT";
  }

  if (cmd === "/help") {
    printInteractiveHelp(state);
    return;
  }

  if (cmd === "/models") {
    console.log(`\n${C.cyan}Available Free Models (19 routes incl. auto):${C.reset}\n  ` + MODELS.map((m) => m === state.model ? `${C.green}* ${m}${C.reset}` : `  ${m}`).join("\n  ") + "\n");
    return;
  }

  if (cmd === "/model") {
    if (!rest) {
      console.log(`${C.cyan}Current model:${C.reset} ${state.model}\n`);
      return;
    }
    if (MODELS.includes(rest)) {
      state.model = rest;
      state.sessionMgr.model = rest;
      saveSettings(Object.assign(loadSettings(), { model: rest }));
      console.log(`${C.green}[OK] Model switched to ${rest}${C.reset}\n`);
    } else {
      console.log(`${C.red}[!] Unknown model "${rest}". Run /models.${C.reset}\n`);
    }
    return;
  }

  if (cmd === "/effort") {
    const e = rest.toLowerCase();
    if (EFFORT[e]) {
      state.effort = e;
      saveSettings(Object.assign(loadSettings(), { effort: e }));
      console.log(`${C.green}[OK] Effort set to ${e} (${EFFORT[e].maxTokens} max tokens)${C.reset}\n`);
    } else {
      console.log(`${C.yellow}Current effort: ${state.effort}. Options: low | med | high | xhigh | max${C.reset}\n`);
    }
    return;
  }

  if (cmd === "/mode") {
    if (!rest) {
      console.log(`${C.cyan}Permission mode:${C.reset} ${state.permMgr.mode} (available: ${MODES.join(", ")})\n`);
      return;
    }
    if (state.permMgr.setMode(rest)) {
      saveSettings(Object.assign(loadSettings(), { permissionMode: rest }));
      console.log(`${C.green}[OK] Permission mode: ${rest}${C.reset}\n`);
    } else {
      console.log(`${C.red}[!] Invalid mode. Use: ${MODES.join(" | ")}${C.reset}\n`);
    }
    return;
  }

  if (cmd === "/auto") {
    const next = state.permMgr.mode === "auto" ? "default" : "auto";
    state.permMgr.setMode(next);
    console.log(`${C.yellow}[*] Permission mode -> ${next}${C.reset}\n`);
    return;
  }

  if (cmd === "/plan") {
    state.permMgr.setMode("plan");
    console.log(`${C.cyan}[*] Entered PLAN mode (read-only).${C.reset}`);
    if (rest) await runAgentTurn(state, rl, `Create an implementation plan without modifying files: ${rest}`, false);
    return;
  }

  if (cmd === "/sessions") {
    const list = SessionManager.listSessionsForCwd(state.permMgr.primaryDir);
    if (!list.length) {
      console.log(`${C.dim}No saved sessions for ${state.permMgr.primaryDir}.${C.reset}\n`);
      return;
    }
    console.log(`\n${C.cyan}Saved Sessions for ${state.permMgr.primaryDir}:${C.reset}`);
    list.slice(0, 15).forEach((s, i) => {
      const cur = s.id === state.sessionMgr.sessionId ? `${C.green}*` : " ";
      console.log(` ${cur} [${i + 1}] ${s.id} | ${s.name} | turns:${s.turns || 0} | ${s.preview || "(empty)"}${C.reset}`);
    });
    console.log("");
    return;
  }

  if (cmd === "/resume") {
    let target = rest;
    if (!target) {
      const list = SessionManager.listSessionsForCwd(state.permMgr.primaryDir);
      if (!list.length) {
        console.log(`${C.dim}No saved chats yet for ${state.permMgr.primaryDir}.${C.reset}\n`);
        return;
      }
      console.log(`\n${C.cyan}${C.bold}Previous Chats (${list.length}):${C.reset}`);
      list.slice(0, 15).forEach((s, i) => {
        const cur = s.id === state.sessionMgr.sessionId ? `${C.green}*` : " ";
        console.log(` ${cur} ${C.bold}[${i + 1}]${C.reset} ${s.name || s.id} ${C.dim}(turns: ${s.turns || 0}) — ${s.preview || "(empty)"}${C.reset}`);
      });
      console.log("");
      const pick = await askLine(rl, `${C.bold}❯${C.reset} Select chat [1-${Math.min(15, list.length)}] (Enter to cancel): `);
      if (!pick) { console.log(`${C.dim}Cancelled.${C.reset}\n`); return; }
      target = pick;
    }
    const hit = state.sessionMgr.loadSession(target);
    if (hit) {
      state.model = state.sessionMgr.model || state.model;
      console.log(`${C.green}[OK] Resumed "${hit.name || hit.id}" (${state.sessionMgr.messages.length} msgs, ${state.sessionMgr.checkpoints.length} checkpoints).${C.reset}\n`);
    } else {
      console.log(`${C.red}[!] Chat "${target}" not found.${C.reset}\n`);
    }
    return;
  }

  if (cmd === "/rename") {
    if (!rest) { console.log(`${C.red}Usage: /rename <new name>${C.reset}\n`); return; }
    state.sessionMgr.rename(rest);
    console.log(`${C.green}[OK] Session renamed to "${rest}".${C.reset}\n`);
    return;
  }

  if (cmd === "/branch") {
    const nid = state.sessionMgr.forkFromCurrent(rest);
    console.log(`${C.green}[OK] Branched into new session ${nid} (${state.sessionMgr.sessionName}).${C.reset}\n`);
    return;
  }

  if (cmd === "/compact") {
    await handleCompact(state, rest);
    return;
  }

  if (cmd === "/enhance") {
    if (!rest) {
      console.log(`${C.red}Usage: /enhance <your rough prompt>${C.reset}\n`);
      return;
    }
    process.stdout.write(`${C.dim}[..] Enhancing prompt...${C.reset}\r`);
    const resp = await state.api.postChat({
      model: "auto",
      max_tokens: 900,
      temperature: 0.4,
      messages: [
        {
          role: "system",
          content: "You are an expert prompt engineer. Rewrite the user's rough prompt into a crystal-clear, structured, high-signal prompt that gets dramatically better results from an AI coding assistant. Return ONLY the enhanced prompt text with no preamble or quotes."
        },
        { role: "user", content: rest }
      ]
    });
    process.stdout.write("                              \r");
    if (resp.status !== 200 || !resp.json || !resp.json.choices) {
      console.log(`${C.red}[!] Prompt enhance failed (HTTP ${resp.status}).${C.reset}\n`);
      return;
    }
    const enhanced = String(resp.json.choices[0].message.content || "").trim();
    console.log(`\n${C.cyan}${C.bold}[ENHANCED PROMPT · ${resp.used || "auto"}]${C.reset}\n${enhanced}\n`);
    await runAgentTurn(state, rl, enhanced, false);
    return;
  }

  if (cmd === "/clear") {
    state.sessionMgr.createSession({ model: state.model, name: rest || "" });
    console.log(`${C.dim}[*] Started fresh session ${state.sessionMgr.sessionId}.${C.reset}\n`);
    return;
  }

  if (cmd === "/export") {
    const out = state.sessionMgr.exportMarkdown(rest);
    console.log(`${C.green}[OK] Exported transcript to ${out}${C.reset}\n`);
    return;
  }

  if (cmd === "/dirs") {
    console.log(`\n${C.cyan}Primary Dir:${C.reset} ${state.permMgr.primaryDir}\n${C.cyan}Allowed Dirs:${C.reset}\n  ` + state.permMgr.listDirs().join("\n  ") + "\n");
    return;
  }

  if (cmd === "/add-dir") {
    if (!rest) { console.log(`${C.red}Usage: /add-dir <path>${C.reset}\n`); return; }
    const added = state.permMgr.addDir(rest);
    console.log(`${C.green}[OK] Added directory access: ${added}${C.reset}\n`);
    return;
  }

  if (cmd === "/remove-dir") {
    if (!rest) { console.log(`${C.red}Usage: /remove-dir <path>${C.reset}\n`); return; }
    const ok = state.permMgr.removeDir(rest);
    console.log(ok ? `${C.green}[OK] Removed directory.${C.reset}\n` : `${C.yellow}[!] Directory was not in extra list.${C.reset}\n`);
    return;
  }

  if (cmd === "/cd") {
    if (!rest) { console.log(`${C.cyan}Primary dir:${C.reset} ${state.permMgr.primaryDir}\n`); return; }
    const next = state.permMgr.setPrimaryDir(rest);
    process.chdir(next);
    state.sessionMgr = new SessionManager({ cwd: next, persist: state.sessionMgr.persist, model: state.model });
    state.sessionMgr.createSession({ model: state.model });
    state.toolExec.sessionMgr = state.sessionMgr;
    console.log(`${C.green}[OK] Switched workspace to ${next} (new session ${state.sessionMgr.sessionId}).${C.reset}\n`);
    return;
  }

  if (cmd === "/permissions") {
    if (parts[1] === "allow" && parts[2]) {
      state.permMgr.allowRules.add(parts.slice(2).join(" "));
      console.log(`${C.green}[OK] Added allow rule.${C.reset}\n`);
      return;
    }
    if (parts[1] === "deny" && parts[2]) {
      state.permMgr.denyRules.add(parts.slice(2).join(" "));
      console.log(`${C.yellow}[OK] Added deny rule.${C.reset}\n`);
      return;
    }
    console.log(`\n${C.cyan}Mode:${C.reset} ${state.permMgr.mode}`);
    console.log(`${C.cyan}Allow rules:${C.reset} ${Array.from(state.permMgr.allowRules).join(", ") || "(none)"}`);
    console.log(`${C.cyan}Deny rules:${C.reset} ${Array.from(state.permMgr.denyRules).join(", ") || "(none)"}\n`);
    return;
  }

  if (cmd === "/init") {
    const target = path.join(state.permMgr.primaryDir, "CLOUDCODE.md");
    if (fs.existsSync(target)) {
      console.log(`${C.yellow}[!] CLOUDCODE.md already exists at ${target}${C.reset}\n`);
      return;
    }
    const entries = fs.readdirSync(state.permMgr.primaryDir).slice(0, 30).join(", ");
    const content = `# CLOUDCODE.md\n\nWorkspace: ${state.permMgr.primaryDir}\nTop-level files: ${entries}\n\n## Project Guidelines\n- Add coding conventions, build commands, and test instructions here.\n`;
    fs.writeFileSync(target, content, "utf8");
    console.log(`${C.green}[OK] Created ${target}${C.reset}\n`);
    return;
  }

  if (cmd === "/memory") {
    const paths = getProjectPaths(state.permMgr.primaryDir);
    if (parts[1] === "add" && parts.slice(2).length) {
      ensureDir(paths.memoryDir);
      fs.appendFileSync(paths.memoryFile, `- [Manual] (${new Date().toISOString().slice(0, 10)}) ${parts.slice(2).join(" ")}\n`, "utf8");
      console.log(`${C.green}[OK] Saved to ${paths.memoryFile}${C.reset}\n`);
      return;
    }
    if (!fs.existsSync(paths.memoryFile)) {
      console.log(`${C.dim}No auto-memory saved yet (${paths.memoryFile}). Use /memory add <note>.${C.reset}\n`);
      return;
    }
    console.log(`\n${C.cyan}Auto-Memory (${paths.memoryFile}):${C.reset}\n${fs.readFileSync(paths.memoryFile, "utf8")}\n`);
    return;
  }

  if (cmd === "/todos") {
    console.log(`\n${C.cyan}Session Todos:${C.reset}\n${await state.toolExec.execute(rl, "todo_list", {})}\n`);
    return;
  }

  if (cmd === "/diff") {
    console.log(`\n${await state.toolExec.execute(rl, "git_diff", { file_path: rest || undefined })}\n`);
    return;
  }

  if (cmd === "/rewind" || cmd === "/undo") {
    const cps = state.sessionMgr.checkpoints;
    if (!cps.length) {
      console.log(`${C.dim}No checkpoints recorded in this session yet.${C.reset}\n`);
      return;
    }
    let turnNum = rest ? Number(rest) : null;
    if (!turnNum) {
      console.log(`\n${C.cyan}Checkpoints:${C.reset}`);
      cps.forEach((c) => {
        const fCount = Object.keys(c.files || {}).length;
        console.log(`  Turn ${c.turn} (${c.ts.slice(11, 19)}) | ${fCount} file snapshot(s) | "${c.prompt}"`);
      });
      if (cmd === "/undo") {
        turnNum = cps[cps.length - 1].turn;
      } else {
        const chosen = await askLine(rl, `${C.yellow}Enter turn # to rewind (or blank to cancel): ${C.reset}`);
        if (!chosen) return;
        turnNum = Number(chosen);
      }
    }
    const scope = cmd === "/undo" ? "both" : (await askLine(rl, `${C.yellow}Scope [both / code / chat] (default: both): ${C.reset}`)) || "both";
    const res = state.sessionMgr.rewindTo(turnNum, scope);
    console.log(`${C.green}[OK] Rewound turn ${res.turn} (${res.scope}); restored ${res.revertedFiles.length} file(s).${C.reset}\n`);
    return;
  }

  if (cmd === "/bg") {
    if (parts[1] === "stop" && parts[2]) {
      console.log(await state.toolExec.execute(rl, "bg_stop", { task_id: parts[2] }) + "\n");
      return;
    }
    console.log(await state.toolExec.execute(rl, "bg_status", { task_id: rest || undefined }) + "\n");
    return;
  }

  if (cmd === "/swarm") {
    if (!rest) { console.log(`${C.red}Usage: /swarm [2|3|4] <goal>${C.reset}\n`); return; }
    let wCount = 3;
    let goal = rest;
    if (/^[234]\s+/.test(rest)) {
      wCount = Number(rest[0]);
      goal = rest.slice(1).trim();
    }
    const out = await runSwarm({ goal, workerCount: wCount, model: state.model, effort: state.effort, toolExec: state.toolExec, api: state.api, rl });
    state.sessionMgr.appendMessage({ role: "user", content: `/swarm ${goal}` });
    state.sessionMgr.appendMessage({ role: "assistant", content: out.summary });
    return;
  }

  if (cmd === "/subtask") {
    if (!rest) { console.log(`${C.red}Usage: /subtask <task>${C.reset}\n`); return; }
    const report = await state.toolExec.execute(rl, "spawn_subagent", { role: "Subtask Specialist", task: rest, read_only: false });
    console.log(`\n${C.magenta}[SUBTASK REPORT]${C.reset}\n${report}\n`);
    return;
  }

  if (cmd === "/agents") {
    const sDir = getProjectPaths(state.permMgr.primaryDir).swarmsDir;
    const files = fs.existsSync(sDir) ? fs.readdirSync(sDir).slice(-10) : [];
    console.log(`\n${C.cyan}Swarm Runs:${C.reset} ${files.length ? files.join(", ") : "(none yet)"}`);
    console.log(`${C.cyan}Background Tasks:${C.reset}\n${await state.toolExec.execute(rl, "bg_status", {})}\n`);
    return;
  }

  if (cmd === "/stats" || cmd === "/cost" || cmd === "/usage") {
    const s = state.api.getSummary();
    console.log(`\n${C.cyan}Session Usage & Cost:${C.reset}`);
    console.log(`  Requests: ${s.requests} (retries: ${s.retries}, failures: ${s.failures})`);
    console.log(`  Tokens  : ${s.totalTokens} total (${s.promptTokens} prompt / ${s.completionTokens} completion)`);
    console.log(`  Latency : ${s.avgLatencyMs}ms avg | Cost: $0.00 (Free AI Pool)\n`);
    return;
  }

  if (cmd === "/doctor") {
    const net = await testWorkerReachable();
    console.log(`\n${C.cyan}CloudCode CLI v${VERSION} Diagnostics:${C.reset}`);
    console.log(`  Node.js      : ${process.version} (OK >= 14)`);
    console.log(`  OS           : ${os.type()} ${os.release()} (${os.arch()})`);
    console.log(`  Config Root  : ${getConfigRoot()}`);
    console.log(`  Workspace    : ${state.permMgr.primaryDir}`);
    console.log(`  Tools Armed  : ${TOOL_SCHEMAS.length}`);
    console.log(`  Worker Check : ${net.ok ? C.green + "ONLINE (HTTP 200)" : C.red + "ERR (" + (net.err || net.status) + ")"} ${C.reset}${C.dim}${net.url}${C.reset}\n`);
    return;
  }

  if (await handleExtraCommand(state, rl, cmd, rest, runAgentTurn)) return;

  const suggestion = suggestClosestCommand(cmd);
  if (suggestion) {
    console.log(`${C.red}[!] Unknown command "${cmd}".${C.reset} ${C.yellow}Did you mean ${C.bold}${suggestion.cmd}${C.reset}${C.yellow}?${C.reset} ${C.dim}(${suggestion.desc})${C.reset}\n`);
  } else {
    console.log(`${C.red}[!] Unknown command "${cmd}". Type /help or press Tab after / for autocomplete.${C.reset}\n`);
  }
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.help) return printCliUsage();
  if (opts.version) return console.log(`CloudCode CLI v${VERSION}`);

  const saved = loadSettings();
  const model = MODELS.includes(opts.model) ? opts.model : (MODELS.includes(saved.model) ? saved.model : "auto");
  const effort = EFFORT[opts.effort] ? opts.effort : (EFFORT[saved.effort] ? saved.effort : "med");
  const permMode = MODES.includes(opts.permissionMode) ? opts.permissionMode : (MODES.includes(saved.permissionMode) ? saved.permissionMode : "default");

  const cwd = process.cwd();
  const isPromptArg = opts.promptArgs.length > 0;
  const nonInteractive = opts.printMode || (isPromptArg && !process.stdin.isTTY);

  const permMgr = new PermissionManager({
    primaryDir: cwd,
    addDirs: opts.addDirs,
    mode: permMode,
    allowRules: saved.allowRules,
    denyRules: saved.denyRules,
    nonInteractive
  });

  const api = new ApiClient();
  const sessionMgr = new SessionManager({ cwd, persist: !opts.noPersist, model });

  if (opts.continueSession || opts.resume !== null) {
    const loaded = sessionMgr.loadSession(opts.resume || "");
    if (loaded) {
      if (opts.forkSession) sessionMgr.forkFromCurrent(opts.name);
      if (!opts.printMode) {
        console.log(`${C.green}[OK] Resumed session ${sessionMgr.sessionId} (${sessionMgr.messages.length} msgs).${C.reset}`);
      }
    } else {
      sessionMgr.createSession({ model, name: opts.name });
    }
  } else {
    sessionMgr.createSession({ model, name: opts.name });
  }

  const state = {
    model,
    effort,
    maxTurns: opts.maxTurns,
    swarmWorkers: saved.swarmWorkers || opts.swarmWorkers || 3,
    permMgr,
    sessionMgr,
    api,
    toolExec: null
  };
  state.toolExec = new ToolExecutor({
    permMgr,
    sessionMgr,
    api,
    getModel: () => state.model,
    getEffort: () => state.effort
  });

  const rl = nonInteractive ? null : readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    completer: createCompleter(state)
  });

  if (isPromptArg) {
    const promptText = opts.promptArgs.join(" ");
    const quietJson = opts.printMode && opts.outputFormat === "json";
    try {
      if (opts.swarm) {
        const res = await runSwarm({ goal: promptText, workerCount: opts.swarmWorkers, model: state.model, effort: state.effort, toolExec: state.toolExec, api: state.api, rl });
        if (quietJson) console.log(JSON.stringify({ ok: true, swarm: res, stats: api.getSummary() }, null, 2));
      } else {
        const res = await runAgentTurn(state, rl, promptText, quietJson);
        if (quietJson) console.log(JSON.stringify(Object.assign({}, res, { sessionId: sessionMgr.sessionId, stats: api.getSummary() }), null, 2));
      }
    } finally {
      if (rl) rl.close();
    }
    return;
  }

  // Trust-this-folder gate on interactive startup
  const trustedDir = await promptTrustFolder(rl, state.permMgr.primaryDir);
  if (!trustedDir) {
    rl.close();
    return;
  }
  if (trustedDir !== state.permMgr.primaryDir) {
    try { process.chdir(trustedDir); } catch (_) {}
    state.permMgr.primaryDir = trustedDir;
    state.permMgr.allowedDirs.add(trustedDir);
  }

  // Clear the trust prompt completely so the UI starts spotless
  if (process.stdout.isTTY) process.stdout.write("\x1b[2J\x1b[H");
  printStartupBanner(state);
  console.log("");
  let rlClosed = false;
  let waitingForPrompt = false;
  rl.on("close", () => { rlClosed = true; });
  const slashMenu = attachGhostHint(rl, state, {
    getStatusLine: () => formatStatusLine(state),
    isWaiting: () => waitingForPrompt
  });

  // Hook rl._refreshLine so readline can never wipe out the bottom divider & status bar
  if (rl && typeof rl._refreshLine === "function" && process.stdout.isTTY) {
    const origRefresh = rl._refreshLine.bind(rl);
    rl._refreshLine = function () {
      origRefresh();
      if (waitingForPrompt && !rlClosed) {
        const line = String(rl.line || "");
        if (!line.startsWith("/")) {
          renderBottomChrome(state, rl);
        }
      }
    };
  }

  // Shift+Tab cycles permission modes live at the prompt and updates the bottom status bar
  if (process.stdin.isTTY) {
    const cycleOrder = ["default", "acceptEdits", "plan", "auto"];
    process.stdin.on("keypress", (_str, key) => {
      if (!waitingForPrompt || !key || !(key.name === "tab" && key.shift)) return;
      const idx = cycleOrder.indexOf(state.permMgr.mode);
      const next = cycleOrder[(idx + 1) % cycleOrder.length];
      state.permMgr.setMode(next);
      const s = loadSettings();
      s.permissionMode = next;
      saveSettings(s);
      if (process.stdout.isTTY) {
        renderBottomChrome(state, rl);
      }
    });
  }

  const promptQueue = [];
  let aiBusy = false;

  const startQueuedTurn = (text) => {
    aiBusy = true;
    if (process.stdout.isTTY) {
      process.stdout.write("\r\x1b[0J");
    }
    runAgentTurn(state, rl, text, false)
      .catch((err) => {
        console.error(`${C.red}[ERR] ${err.message || err}${C.reset}\n`);
      })
      .finally(() => {
        aiBusy = false;
        if (promptQueue.length > 0 && !rlClosed) {
          const next = promptQueue.shift();
          console.log(`${C.cyan}[NEXT] Running queued prompt: ${C.dim}${next.slice(0, 70)}${C.reset}`);
          startQueuedTurn(next);
        } else if (!rlClosed && waitingForPrompt) {
          renderBottomChrome(state, rl);
        }
      });
  };

  const promptLoop = () => {
    if (rlClosed) return;
    renderTopDivider();
    // Reserve 2 lines below the prompt so \x1b[1B never scrolls the terminal
    if (process.stdout.isTTY) process.stdout.write("\n\n\x1b[2A");
    waitingForPrompt = true;
    setImmediate(() => {
      if (waitingForPrompt && !rlClosed) renderBottomChrome(state, rl);
    });
    rl.question(`${C.bold}❯${C.reset} `, async (rawLine) => {
      waitingForPrompt = false;
      if (process.stdout.isTTY) {
        // Erase the old bottom divider / status bar / slash menu cleanly below the submitted prompt
        process.stdout.write("\x1b[0J\n");
      }
      const trimmed = String(rawLine || "").trim();
      if (!trimmed) return promptLoop();
      try {
        if (trimmed.startsWith("/attach ")) {
          const filePath = trimmed.slice(8).trim().replace(/^["']|["']$/g, "");
          const resolved = path.resolve(state.permMgr.primaryDir, filePath);
          if (!fs.existsSync(resolved)) {
            console.error(`${C.red}[ERR] File not found: ${resolved}${C.reset}\n`);
          } else {
            const content = fs.readFileSync(resolved, "utf8");
            state.attachedFiles = state.attachedFiles || [];
            state.attachedFiles.push({ path: resolved, name: path.basename(resolved), content });
            console.log(`${C.green}[ATTACHED] ${path.basename(resolved)} (${content.length} chars) — will be sent with your next prompt.${C.reset}\n`);
          }
        } else if (trimmed.startsWith("/")) {
          const sig = await handleSlashCommand(state, rl, trimmed);
          if (sig === "EXIT") return;
        } else {
          let finalPrompt = trimmed;
          // Auto-convert large copy-pastes (>1200 chars) into a .txt file
          if (finalPrompt.length > 1200) {
            const pasteFile = path.join(os.tmpdir(), `cloudcode-paste-${Date.now()}.txt`);
            fs.writeFileSync(pasteFile, finalPrompt, "utf8");
            console.log(`${C.cyan}[PASTE] Large paste (${finalPrompt.length} chars) saved to ${pasteFile}${C.reset}\n`);
            finalPrompt = `The user pasted a large block of text (${finalPrompt.length} chars) saved to ${pasteFile}. Read or use this content:\n\n${finalPrompt}`;
          }
          if (state.attachedFiles && state.attachedFiles.length > 0) {
            const filesBlock = state.attachedFiles
              .map((f) => `--- Attached File: ${f.name} (${f.path}) ---\n${f.content}`)
              .join("\n\n");
            finalPrompt = `${filesBlock}\n\n${finalPrompt}`;
            state.attachedFiles = [];
          }
          if (aiBusy) {
            promptQueue.push(finalPrompt);
            console.log(`${C.yellow}[QUEUED] AI is still working — queued (#${promptQueue.length}) and will run automatically next.${C.reset}\n`);
          } else {
            // Run AI turn asynchronously so the prompt stays live for /btw, /connect, /status, etc.
            startQueuedTurn(finalPrompt);
          }
        }
      } catch (err) {
        console.error(`${C.red}[ERR] ${err.message || err}${C.reset}\n`);
      }
      if (!rlClosed) promptLoop();
    });
  };
  promptLoop();
}

main();
