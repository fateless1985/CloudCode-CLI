// CloudCode CLI v2.0 — Folder Access Control & Permission Modes
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { C } = require("./config");

const MODES = ["default", "acceptEdits", "plan", "auto", "dontAsk"];

const READ_ONLY_TOOLS = new Set([
  "read_file",
  "list_dir",
  "tree_view",
  "glob_files",
  "grep_search",
  "git_status",
  "git_diff",
  "todo_list",
  "bg_status"
]);

const FILE_WRITE_TOOLS = new Set([
  "write_file",
  "edit_file",
  "multi_edit",
  "delete_file",
  "memory_save"
]);

const FILE_ALL_TOOLS = new Set([
  "read_file",
  "write_file",
  "edit_file",
  "multi_edit",
  "delete_file",
  "list_dir",
  "tree_view",
  "glob_files",
  "grep_search"
]);

function isSubPath(targetPath, parentPath) {
  const rel = path.relative(parentPath, targetPath);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function askQuestion(rl, promptText) {
  return new Promise((resolve) => {
    if (!rl || typeof rl.question !== "function") return resolve("");
    rl.question(promptText, (ans) => resolve(String(ans || "").trim()));
  });
}

class PermissionManager {
  constructor(opts) {
    const options = opts || {};
    this.primaryDir = path.resolve(options.primaryDir || process.cwd());
    this.allowedDirs = new Set([this.primaryDir]);
    for (const d of (options.addDirs || [])) {
      this.addDir(d);
    }
    this.mode = MODES.includes(options.mode) ? options.mode : "default";
    this.allowRules = new Set(options.allowRules || []);
    this.denyRules = new Set(options.denyRules || []);
    this.nonInteractive = Boolean(options.nonInteractive);
  }

  setMode(nextMode) {
    if (!MODES.includes(nextMode)) return false;
    this.mode = nextMode;
    return true;
  }

  setPrimaryDir(nextDir) {
    const resolved = path.resolve(this.primaryDir, String(nextDir || "."));
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
      throw new Error(`Not a directory: ${resolved}`);
    }
    this.primaryDir = resolved;
    this.allowedDirs.add(resolved);
    return resolved;
  }

  addDir(dirPath) {
    const resolved = path.resolve(this.primaryDir, String(dirPath || ""));
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
      throw new Error(`Directory does not exist: ${resolved}`);
    }
    this.allowedDirs.add(resolved);
    return resolved;
  }

  removeDir(dirPath) {
    const resolved = path.resolve(this.primaryDir, String(dirPath || ""));
    if (resolved === this.primaryDir) {
      throw new Error("Cannot remove primary working directory; use /cd to switch it.");
    }
    return this.allowedDirs.delete(resolved);
  }

  listDirs() {
    return Array.from(this.allowedDirs);
  }

  resolvePath(p) {
    const raw = String(p || ".");
    return path.isAbsolute(raw) ? path.resolve(raw) : path.resolve(this.primaryDir, raw);
  }

  isPathAllowed(absPath) {
    const resolved = path.resolve(absPath);
    for (const dir of this.allowedDirs) {
      if (isSubPath(resolved, dir)) return true;
    }
    return false;
  }

  _matchesRule(ruleSet, toolName, args) {
    if (ruleSet.has(toolName)) return true;
    if (toolName === "run_command" && args && args.command) {
      const firstWord = String(args.command).trim().split(/\s+/)[0];
      if (firstWord && ruleSet.has(`run_command:${firstWord}`)) return true;
    }
    return false;
  }

  async check(rl, toolName, args) {
    // 1. Explicit deny rules always block
    if (this._matchesRule(this.denyRules, toolName, args)) {
      return { allowed: false, reason: `Blocked by deny rule for ${toolName}.` };
    }

    // 2. Plan mode blocks all mutations & shell execution
    if (this.mode === "plan" && !READ_ONLY_TOOLS.has(toolName) && toolName !== "todo_write" && toolName !== "spawn_subagent") {
      return {
        allowed: false,
        reason: `Blocked in PLAN mode (read-only). Switch via /mode acceptEdits or /mode default to apply changes.`
      };
    }

    // 3. Path boundary enforcement for file tools
    if (FILE_ALL_TOOLS.has(toolName)) {
      const targetRaw = (args && (args.file_path || args.dir)) || ".";
      const absTarget = this.resolvePath(targetRaw);
      if (!this.isPathAllowed(absTarget)) {
        const parentDir = fs.existsSync(absTarget) && fs.statSync(absTarget).isDirectory()
          ? absTarget
          : path.dirname(absTarget);

        if (this.nonInteractive || this.mode === "dontAsk" || !rl) {
          return {
            allowed: false,
            reason: `Path outside allowed directories: ${absTarget}. Pass --add-dir "${parentDir}" or run /add-dir.`
          };
        }

        const ans = (await askQuestion(
          rl,
          `${C.yellow}[FOLDER ACCESS] ${toolName} targets outside allowed dirs: ${absTarget}\nGrant access to ${parentDir}? [y/N]: ${C.reset}`
        )).toLowerCase();
        if (ans === "y" || ans === "yes") {
          try {
            if (fs.existsSync(parentDir) && fs.statSync(parentDir).isDirectory()) {
              this.allowedDirs.add(parentDir);
            } else {
              // Add nearest existing ancestor inside parent chain or allow if mkdir parent
              this.allowedDirs.add(parentDir);
            }
          } catch (_) {
            this.allowedDirs.add(parentDir);
          }
        } else {
          return { allowed: false, reason: `Folder access denied for ${absTarget}.` };
        }
      }
    }

    // 4. Read-only and todo/subagent tools auto-run once path check passes
    if (READ_ONLY_TOOLS.has(toolName) || toolName === "todo_write" || toolName === "spawn_subagent") {
      return { allowed: true };
    }

    // 5. Allow rules or auto mode
    if (this.mode === "auto" || this._matchesRule(this.allowRules, toolName, args)) {
      return { allowed: true };
    }

    // 6. acceptEdits auto-approves file writes/edits & memory_save
    if (this.mode === "acceptEdits" && FILE_WRITE_TOOLS.has(toolName)) {
      return { allowed: true };
    }

    // 7. dontAsk denies unapproved mutating calls
    if (this.mode === "dontAsk" || this.nonInteractive || !rl) {
      return {
        allowed: false,
        reason: `Permission required for ${toolName} in ${this.mode} mode (non-interactive).`
      };
    }

    // 8. Interactive confirmation in default (or shell/web in acceptEdits)
    let detail = "";
    if (toolName === "run_command" || toolName === "bg_start") detail = String(args.command || "");
    else if (toolName === "web_fetch") detail = String(args.url || "");
    else detail = String(args.file_path || args.note || "");

    const promptText =
      `${C.yellow}[APPROVE] ${toolName} (${detail.slice(0, 120)})\n` +
      `  [y] Yes once  [a] Always ${toolName}  [A] Switch to auto mode  [d] Deny rule  [N] No: ${C.reset}`;
    const ans = await askQuestion(rl, promptText);

    if (ans === "y" || ans === "yes") return { allowed: true };
    if (ans === "a" || ans === "always") {
      this.allowRules.add(toolName);
      return { allowed: true };
    }
    if (ans === "A") {
      this.mode = "auto";
      console.log(`${C.green}[*] Switched permission mode to AUTO.${C.reset}`);
      return { allowed: true };
    }
    if (ans === "d" || ans === "deny") {
      this.denyRules.add(toolName);
      return { allowed: false, reason: `Added deny rule for ${toolName}.` };
    }
    return { allowed: false, reason: "Denied by user." };
  }
}

module.exports = { PermissionManager, MODES, READ_ONLY_TOOLS, FILE_WRITE_TOOLS };
