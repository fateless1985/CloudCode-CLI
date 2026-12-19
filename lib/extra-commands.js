// CloudCode CLI v2.0 — Power-User Slash Commands (68+ total commands with core)
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { execSync } = require("child_process");
const { VERSION, C, MODELS, EFFORT, getConfigRoot, loadSettings, saveSettings } = require("./config");
const { checkDesktopHealth, DesktopBridgeClient, BlenderDirectClient, RobloxStudioDirectClient } = require("./desktop-bridge");

const THEME_COLORS = {
  cyan: "\x1b[36m",
  blue: "\x1b[38;5;75m",
  purple: "\x1b[38;5;141m",
  green: "\x1b[32m",
  amber: "\x1b[33m",
  rose: "\x1b[38;5;211m",
  white: "\x1b[37m"
};

function copyToClipboard(text) {
  try {
    if (process.platform === "win32") {
      execSync("clip", { input: text, stdio: ["pipe", "ignore", "ignore"] });
      return true;
    }
    if (process.platform === "darwin") {
      execSync("pbcopy", { input: text, stdio: ["pipe", "ignore", "ignore"] });
      return true;
    }
    execSync("xclip -selection clipboard", { input: text, stdio: ["pipe", "ignore", "ignore"] });
    return true;
  } catch (_) {
    return false;
  }
}

function findSkillsDir(primaryDir) {
  const candidates = [
    path.join(primaryDir, "skills"),
    path.join(__dirname, "..", "..", "CloudCode Source", "skills"),
    path.join(__dirname, "..", "..", "CloudCode Windows", "skills"),
    path.join(getConfigRoot(), "skills")
  ];
  return candidates.find((d) => fs.existsSync(d) && fs.statSync(d).isDirectory()) || null;
}

function runShell(cmd, cwd) {
  return execSync(cmd, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 4 * 1024 * 1024 });
}

async function handleExtraCommand(state, rl, cmd, arg, runAgentTurn) {
  const cwd = state.permMgr.primaryDir;

  if (cmd === "/restart") {
    const { spawnSync } = require("child_process");
    console.log(`${C.cyan}[..] Restarting CloudCode CLI...${C.reset}\n`);
    if (state.desktopBridge) state.desktopBridge.disconnect();
    if (state.blenderBridge) state.blenderBridge.disconnect();
    if (state.robloxBridge) state.robloxBridge.disconnect();
    if (rl) rl.close();
    const cliEntry = path.resolve(__dirname, "..", "cloudcode-cli.js");
    const res = spawnSync(process.execPath, [cliEntry, ...process.argv.slice(2)], { stdio: "inherit" });
    process.exit(res.status || 0);
  }

  if (cmd === "/connect") {
    const port = Number(arg) || 17615;
    if (!state.desktopBridge) state.desktopBridge = new DesktopBridgeClient();
    const frames = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
    let fi = 0;
    const anim = process.stdout.isTTY
      ? setInterval(() => {
          process.stdout.write(`\r${C.cyan}${frames[fi++ % frames.length]} Linking CloudCode CLI ↔ Desktop (${port}) + Blender + Roblox...${C.reset}`);
        }, 70)
      : null;

    const health = await checkDesktopHealth(port);
    let desktopCount = 0;
    if (health.ok) {
      try {
        await state.desktopBridge.connect(port);
        const tools = await state.desktopBridge.listTools();
        desktopCount = tools.length;
      } catch (_) {}
    }

    let blenderOK = false;
    if (state.blenderBridge || typeof BlenderDirectClient === "function") {
      if (!state.blenderBridge) state.blenderBridge = new BlenderDirectClient();
      const bRes = await state.blenderBridge.connect().catch(() => ({ ok: false }));
      blenderOK = Boolean(bRes && bRes.ok);
    }

    if (anim) {
      clearInterval(anim);
      process.stdout.write("\r\x1b[2K");
    }

    if (health.ok && desktopCount > 0) {
      console.log(`${C.green}${C.bold}◈ Connected to CloudCode Desktop (127.0.0.1:${port}) — ${desktopCount} live MCP tools unlocked!${C.reset}`);
      if (blenderOK) console.log(`${C.green}◈ Blender Direct Bridge linked (2 tools)${C.reset}`);
      console.log(`${C.dim}You can now use Roblox Studio, Studio3D, Blender, PixelSight, TTS, and all Desktop MCP tools. Run /mcp to list them.${C.reset}\n`);
    } else if (blenderOK) {
      console.log(`${C.green}${C.bold}◈ Connected directly to Blender (Desktop app not running on :${port}).${C.reset}\n`);
    } else {
      console.log(`${C.red}[ERR] CloudCode Desktop not detected on 127.0.0.1:${port}${C.reset}`);
      console.log(`${C.dim}Make sure CloudCodeDesktopOSS is open and its bridge is running, then run /connect.${C.reset}\n`);
    }
    return true;
  }

  if (cmd === "/connect-blender") {
    if (!state.blenderBridge) state.blenderBridge = new BlenderDirectClient();
    const res = await state.blenderBridge.connect();
    if (res.ok) {
      console.log(`${C.green}${C.bold}[OK] Connected directly to Blender (${res.mode}) — 2 live tools unlocked!${C.reset}\n`);
    } else {
      console.log(`${C.red}[ERR] ${res.err}${C.reset}\n${C.dim}Open Blender and click "Start CloudCode Bridge" in the N-panel, then run /connect-blender.${C.reset}\n`);
    }
    return true;
  }

  if (cmd === "/autoretry" || cmd === "/retry") {
    const s = loadSettings();
    const next = s.autoRetry === false ? true : false;
    s.autoRetry = next;
    saveSettings(s);
    state.autoRetry = next;
    console.log(`${C.green}[OK] Multi-model auto-retry ${next ? "ON (automatically rotates Free AI models on failure/timeout)" : "OFF"}.${C.reset}\n`);
    return true;
  }

  if (cmd === "/connect-roblox") {
    if (!state.robloxBridge) state.robloxBridge = new RobloxStudioDirectClient();
    process.stdout.write(`${C.dim}[..] Connecting to Roblox Studio MCP...${C.reset}\r`);
    const res = await state.robloxBridge.connect(arg || undefined);
    process.stdout.write("                                              \r");
    if (res.ok) {
      console.log(`${C.green}${C.bold}[OK] Connected directly to Roblox Studio (${res.toolCount} live MCP tools unlocked)!${C.reset}\n`);
    } else {
      console.log(`${C.red}[ERR] ${res.err}${C.reset}\n${C.dim}Open Roblox Studio with Assistant/MCP enabled, or pass a custom path: /connect-roblox <path-to-StudioMCP>${C.reset}\n`);
    }
    return true;
  }

  if (cmd === "/disconnect") {
    let any = false;
    if (state.desktopBridge && state.desktopBridge.connected) { state.desktopBridge.disconnect(); any = true; }
    if (state.blenderBridge && state.blenderBridge.connected) { state.blenderBridge.disconnect(); any = true; }
    if (state.robloxBridge && state.robloxBridge.connected) { state.robloxBridge.disconnect(); any = true; }
    console.log(any
      ? `${C.yellow}[OK] Disconnected all live bridges (Desktop / Roblox Studio / Blender).${C.reset}\n`
      : `${C.dim}No active bridges connected.${C.reset}\n`);
    return true;
  }

  if (cmd === "/mcp") {
    if (!state.desktopBridge || !state.desktopBridge.connected) {
      console.log(`${C.yellow}[!] Not connected to CloudCode Desktop. Run ${C.bold}/connect${C.reset}${C.yellow} first.${C.reset}\n`);
      return true;
    }
    const tools = state.desktopBridge.tools || [];
    console.log(`\n${C.cyan}${C.bold}Connected CloudCode Desktop MCP Tools (${tools.length}):${C.reset}`);
    tools.slice(0, 40).forEach((t) => console.log(`  • ${C.bold}${t.name}${C.reset} ${C.dim}${String(t.description || "").slice(0, 70)}${C.reset}`));
    if (tools.length > 40) console.log(`  ${C.dim}... and ${tools.length - 40} more${C.reset}`);
    console.log("");
    return true;
  }

  if (cmd === "/workers" || cmd === "/fanout") {
    const n = Number(arg);
    if (!Number.isInteger(n) || n < 1 || n > 8) {
      console.log(`${C.cyan}Current sub-agent fan-out:${C.reset} ${C.bold}${state.swarmWorkers || 3} agents${C.reset}\n${C.dim}Usage: /workers <1..8>  (e.g. /workers 5)${C.reset}\n`);
      return true;
    }
    state.swarmWorkers = n;
    const s = loadSettings(); s.swarmWorkers = n; saveSettings(s);
    console.log(`${C.green}[OK] Sub-agent fan-out set to ${n} agent${n === 1 ? "" : "s"} (used by /swarm).${C.reset}\n`);
    return true;
  }

  if (cmd === "/fast") {
    state.effort = state.effort === "low" ? "med" : "low";
    const s = loadSettings(); s.effort = state.effort; saveSettings(s);
    console.log(`${C.green}[OK] Fast mode ${state.effort === "low" ? "ON (effort: low)" : "OFF (effort: med)"}.${C.reset}\n`);
    return true;
  }

  if (cmd === "/think") {
    state.effort = state.effort === "max" ? "high" : "max";
    const s = loadSettings(); s.effort = state.effort; saveSettings(s);
    console.log(`${C.green}[OK] Deep think mode ${state.effort === "max" ? "ON (effort: max)" : "OFF (effort: high)"}.${C.reset}\n`);
    return true;
  }

  if (cmd === "/color" || cmd === "/theme") {
    const pick = arg.toLowerCase();
    if (!pick || !THEME_COLORS[pick]) {
      console.log(`${C.cyan}Available prompt themes:${C.reset} ${Object.keys(THEME_COLORS).join(", ")}\n${C.dim}Usage: /color <name>${C.reset}\n`);
      return true;
    }
    state.accentColor = THEME_COLORS[pick];
    const s = loadSettings(); s.theme = pick; saveSettings(s);
    console.log(`${state.accentColor}[OK] Prompt bar theme set to "${pick}".${C.reset}\n`);
    return true;
  }

  if (cmd === "/status") {
    const msgs = state.sessionMgr.messages.length;
    const estTokens = Math.round(JSON.stringify(state.sessionMgr.messages).length / 4);
    console.log(`\n${C.cyan}${C.bold}CloudCode CLI v${VERSION} Status${C.reset}`);
    console.log(`  Workspace : ${cwd}`);
    console.log(`  Model     : ${state.model}  |  Effort: ${state.effort}  |  Mode: ${state.permMgr.mode}`);
    console.log(`  Session   : ${state.sessionMgr.sessionId || "ephemeral"} (${msgs} msgs, ~${estTokens} tokens)`);
    console.log(`  BG Tasks  : ${state.toolExec.bgTasks.size}  |  Trusted dirs: ${(loadSettings().trustedFolders || []).length}\n`);
    return true;
  }

  if (cmd === "/version") {
    console.log(`${C.cyan}CloudCode CLI v${VERSION}${C.reset} (Node ${process.version}, ${process.platform}/${os.arch()})\n`);
    return true;
  }

  if (cmd === "/changelog") {
    console.log(`\n${C.cyan}${C.bold}CloudCode CLI v${VERSION} Highlights:${C.reset}`);
    console.log(`  • White-cloud mascot + framed ❯ prompt + live Shift+Tab mode cycling`);
    console.log(`  • Live / command dropdown menu with arrow-key navigation & Tab completion`);
    console.log(`  • 68+ slash commands (git, review, commit, skills, btw, copy, context, security)`);
    console.log(`  • Trust-this-folder startup gate & input lock while AI is thinking\n`);
    return true;
  }

  if (cmd === "/config") {
    const cfgPath = path.join(getConfigRoot(), "settings.json");
    console.log(`\n${C.cyan}Config (${cfgPath}):${C.reset}\n${JSON.stringify(loadSettings(), null, 2)}\n`);
    return true;
  }

  if (cmd === "/autocompact") {
    const s = loadSettings();
    s.autoCompact = !s.autoCompact;
    saveSettings(s);
    console.log(`${C.green}[OK] Auto-compact ${s.autoCompact ? "ENABLED" : "DISABLED"}.${C.reset}\n`);
    return true;
  }

  if (cmd === "/context") {
    const msgs = state.sessionMgr.messages;
    const userCount = msgs.filter((m) => m.role === "user").length;
    const asstCount = msgs.filter((m) => m.role === "assistant").length;
    const toolCount = msgs.filter((m) => m.role === "tool").length;
    const chars = JSON.stringify(msgs).length;
    const approxTokens = Math.round(chars / 4);
    console.log(`\n${C.cyan}${C.bold}Context Window Usage:${C.reset}`);
    console.log(`  Messages : ${msgs.length} total (${userCount} user, ${asstCount} assistant, ${toolCount} tool)`);
    console.log(`  Est Size : ~${approxTokens.toLocaleString()} tokens (${(chars / 1024).toFixed(1)} KB)`);
    console.log(`  Tip      : Run ${C.bold}/compact${C.reset} to summarize older turns and free context.\n`);
    return true;
  }

  if (cmd === "/copy") {
    const idx = Math.max(1, Number(arg || 1));
    const replies = state.sessionMgr.messages.filter((m) => m.role === "assistant" && m.content);
    const target = replies[replies.length - idx];
    if (!target) {
      console.log(`${C.yellow}[!] No assistant response #${idx} to copy.${C.reset}\n`);
      return true;
    }
    const ok = copyToClipboard(target.content);
    console.log(ok
      ? `${C.green}[OK] Copied response #${idx} (${target.content.length} chars) to clipboard.${C.reset}\n`
      : `${C.red}[ERR] Clipboard command unavailable on this system.${C.reset}\n`);
    return true;
  }

  if (cmd === "/history") {
    const prompts = state.sessionMgr.messages.filter((m) => m.role === "user" && m.content);
    console.log(`\n${C.cyan}Session Prompt History (${prompts.length}):${C.reset}`);
    prompts.slice(-15).forEach((m, i) => console.log(`  ${C.dim}${i + 1}.${C.reset} ${String(m.content).split("\n")[0].slice(0, 90)}`));
    console.log("");
    return true;
  }

  if (cmd === "/btw") {
    if (!arg) {
      console.log(`${C.yellow}Usage: /btw <quick side question>${C.reset}\n`);
      return true;
    }
    process.stdout.write(`${C.dim}[btw] thinking...${C.reset}\r`);
    const resp = await state.api.postChat({
      model: state.model,
      max_tokens: 1024,
      temperature: 0.3,
      messages: [
        { role: "system", content: "Answer concisely in 2-5 lines. This is a quick side question." },
        { role: "user", content: arg }
      ]
    });
    process.stdout.write("                           \r");
    const txt = resp.json && resp.json.choices && resp.json.choices[0] && resp.json.choices[0].message && resp.json.choices[0].message.content;
    console.log(`\n${C.cyan}[btw]${C.reset} ${(txt || "No response.").trim()}\n`);
    return true;
  }

  if (cmd === "/ls") {
    const dir = arg ? path.resolve(cwd, arg) : cwd;
    try {
      const items = fs.readdirSync(dir, { withFileTypes: true }).slice(0, 60);
      console.log(`\n${C.cyan}${dir}:${C.reset}`);
      items.forEach((d) => console.log(`  ${d.isDirectory() ? C.bold + d.name + "/" + C.reset : d.name}`));
      console.log("");
    } catch (e) {
      console.log(`${C.red}[ERR] ${e.message}${C.reset}\n`);
    }
    return true;
  }

  if (cmd === "/tree") {
    const out = await state.toolExec.execute(rl, "tree_view", JSON.stringify({ path: arg || ".", max_depth: 3 }));
    console.log(`\n${out}\n`);
    return true;
  }

  if (cmd === "/find") {
    const out = await state.toolExec.execute(rl, "glob_files", JSON.stringify({ pattern: arg || "*", dir: cwd }));
    console.log(`\n${out}\n`);
    return true;
  }

  if (cmd === "/grep") {
    if (!arg) { console.log(`${C.yellow}Usage: /grep <pattern>${C.reset}\n`); return true; }
    const out = await state.toolExec.execute(rl, "grep_search", JSON.stringify({ query: arg, dir: cwd }));
    console.log(`\n${out}\n`);
    return true;
  }

  if (cmd === "/read") {
    if (!arg) { console.log(`${C.yellow}Usage: /read <file>${C.reset}\n`); return true; }
    const out = await state.toolExec.execute(rl, "read_file", JSON.stringify({ file_path: arg, start_line: 1, end_line: 120 }));
    console.log(`\n${out}\n`);
    return true;
  }

  if (cmd === "/open") {
    const target = arg ? path.resolve(cwd, arg) : cwd;
    try {
      if (process.platform === "win32") execSync(`start "" "${target}"`, { stdio: "ignore" });
      else if (process.platform === "darwin") execSync(`open "${target}"`, { stdio: "ignore" });
      else execSync(`xdg-open "${target}"`, { stdio: "ignore" });
      console.log(`${C.green}[OK] Opened ${target}${C.reset}\n`);
    } catch (e) {
      console.log(`${C.red}[ERR] ${e.message}${C.reset}\n`);
    }
    return true;
  }

  if (cmd === "/trust") {
    const s = loadSettings();
    const list = Array.isArray(s.trustedFolders) ? s.trustedFolders : [];
    console.log(`\n${C.cyan}Trusted Folders (${list.length}):${C.reset}`);
    list.forEach((f, i) => console.log(`  ${i + 1}. ${f}`));
    console.log("");
    return true;
  }

  if (cmd === "/git") {
    try {
      const branch = runShell("git rev-parse --abbrev-ref HEAD", cwd).trim();
      const status = runShell("git status -s", cwd).trim() || "(clean)";
      const log = runShell("git log -n 5 --oneline", cwd).trim();
      console.log(`\n${C.cyan}Git Branch:${C.reset} ${C.bold}${branch}${C.reset}\n${C.cyan}Status:${C.reset}\n${status}\n\n${C.cyan}Recent Commits:${C.reset}\n${log}\n`);
    } catch (e) {
      console.log(`${C.yellow}[!] Not a git repository or git unavailable.${C.reset}\n`);
    }
    return true;
  }

  if (cmd === "/commit") {
    await runAgentTurn(state, rl, `Inspect git status and git diff, then craft a clear conventional commit message${arg ? ` (context: ${arg})` : ""} and commit the staged/relevant changes.`, false);
    return true;
  }

  if (cmd === "/review") {
    await runAgentTurn(state, rl, `Review the current git diff (or recent changes${arg ? ` in ${arg}` : ""}) for bugs, edge cases, security issues, and performance improvements. Provide a concise prioritized report.`, false);
    return true;
  }

  if (cmd === "/pr") {
    await runAgentTurn(state, rl, `Inspect git log and git diff against the base branch and draft a clean Pull Request title, summary, and test plan${arg ? ` (${arg})` : ""}.`, false);
    return true;
  }

  if (cmd === "/test") {
    await runAgentTurn(state, rl, `Detect this project's test runner and run the test suite${arg ? ` focusing on ${arg}` : ""}. Report any failures clearly.`, false);
    return true;
  }

  if (cmd === "/build") {
    await runAgentTurn(state, rl, `Detect this project's build command and run a build${arg ? ` (${arg})` : ""}. Report any errors.`, false);
    return true;
  }

  if (cmd === "/lint") {
    await runAgentTurn(state, rl, `Run the project linter/typechecker${arg ? ` on ${arg}` : ""} and summarize issues.`, false);
    return true;
  }

  if (cmd === "/fix") {
    await runAgentTurn(state, rl, `Run the project's build/tests, diagnose any errors${arg ? ` related to ${arg}` : ""}, fix them cleanly, and re-verify.`, false);
    return true;
  }

  if (cmd === "/security") {
    await runAgentTurn(state, rl, `Audit this workspace for hardcoded secrets, unsafe shell/SQL/XSS patterns, and dependency risks${arg ? ` in ${arg}` : ""}.`, false);
    return true;
  }

  if (cmd === "/skills") {
    const dir = findSkillsDir(cwd);
    if (!dir) {
      console.log(`${C.yellow}[!] No skills directory found.${C.reset}\n`);
      return true;
    }
    const files = fs.readdirSync(dir).filter((f) => f.endsWith(".md")).sort();
    console.log(`\n${C.cyan}${C.bold}CloudCode Local Skills (${files.length})${C.reset} ${C.dim}(${dir})${C.reset}`);
    files.forEach((f) => console.log(`  • ${f.replace(/\.md$/, "")}`));
    console.log(`\n${C.dim}Load one into context with: /skill <name>${C.reset}\n`);
    return true;
  }

  if (cmd === "/skill") {
    const dir = findSkillsDir(cwd);
    if (!dir || !arg) {
      console.log(`${C.yellow}Usage: /skill <name>  (run /skills to list all)${C.reset}\n`);
      return true;
    }
    const files = fs.readdirSync(dir).filter((f) => f.endsWith(".md"));
    const match = files.find((f) => f.toLowerCase().includes(arg.toLowerCase()));
    if (!match) {
      console.log(`${C.red}[!] Skill not found matching "${arg}".${C.reset}\n`);
      return true;
    }
    const body = fs.readFileSync(path.join(dir, match), "utf8").slice(0, 12000);
    state.sessionMgr.appendMessage({ role: "user", content: `[Loaded CloudCode Skill: ${match}]\n${body}` });
    console.log(`${C.green}[OK] Loaded skill "${match}" into active session context.${C.reset}\n`);
    return true;
  }

  if (cmd === "/remember") {
    if (!arg) { console.log(`${C.yellow}Usage: /remember <fact or preference>${C.reset}\n`); return true; }
    const out = await state.toolExec.execute(rl, "memory_save", JSON.stringify({ note: arg }));
    console.log(`${C.green}[OK] ${out}${C.reset}\n`);
    return true;
  }

  if (cmd === "/forget") {
    const memPath = path.join(getConfigRoot(), "memory.md");
    if (fs.existsSync(memPath)) fs.writeFileSync(memPath, "", "utf8");
    console.log(`${C.green}[OK] Cleared saved auto-memory.${C.reset}\n`);
    return true;
  }

  if (cmd === "/todo") {
    if (!arg) { console.log(`${C.yellow}Usage: /todo <task description>${C.reset}\n`); return true; }
    const out = await state.toolExec.execute(rl, "todo_write", JSON.stringify({ items: [{ title: arg, status: "pending" }] }));
    console.log(`${C.green}[OK] ${out}${C.reset}\n`);
    return true;
  }

  if (cmd === "/run" || cmd === "/sh") {
    if (!arg) { console.log(`${C.yellow}Usage: /run <shell command>${C.reset}\n`); return true; }
    try {
      const out = runShell(arg, cwd);
      console.log(`\n${out || "(no output)"}\n`);
    } catch (e) {
      console.log(`${C.red}${e.stdout || ""}${e.stderr || e.message}${C.reset}\n`);
    }
    return true;
  }

  if (cmd === "/hooks") {
    const s = loadSettings();
    console.log(`\n${C.cyan}Configured Hooks:${C.reset} ${JSON.stringify(s.hooks || {}, null, 2)}\n`);
    return true;
  }

  if (cmd === "/bug") {
    console.log(`\n${C.cyan}Diagnostic Snapshot:${C.reset}`);
    console.log(`  CloudCode CLI v${VERSION} | Node ${process.version} | ${os.type()} ${os.release()} (${os.arch()})`);
    console.log(`  Model: ${state.model} | Effort: ${state.effort} | Mode: ${state.permMgr.mode} | Msgs: ${state.sessionMgr.messages.length}\n`);
    return true;
  }

  if (cmd === "/shortcuts") {
    console.log(`\n${C.cyan}${C.bold}Keyboard Shortcuts:${C.reset}`);
    console.log(`  Shift+Tab    Cycle permission mode (default → acceptEdits → plan → auto)`);
    console.log(`  /            Open live slash-command dropdown menu`);
    console.log(`  Up / Down    Navigate slash menu (or command history when menu is closed)`);
    console.log(`  Tab          Autocomplete highlighted slash command`);
    console.log(`  Ctrl+C       Abort / exit\n`);
    return true;
  }

  return false;
}

module.exports = {
  THEME_COLORS,
  handleExtraCommand
};
