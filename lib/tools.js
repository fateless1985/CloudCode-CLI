// CloudCode CLI v2.0 — 20 Autonomous Workspace, Shell, Git, Web, Memory & Subagent Tools
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const https = require("https");
const { execSync, spawn } = require("child_process");
const { C, EFFORT, ensureDir, getProjectPaths } = require("./config");

const TOOL_SCHEMAS = [
  {
    type: "function",
    function: {
      name: "read_file",
      description: "Read a UTF-8 file with line numbers. Optional 1-based start_line and end_line.",
      parameters: {
        type: "object",
        properties: {
          file_path: { type: "string" },
          start_line: { type: "integer" },
          end_line: { type: "integer" }
        },
        required: ["file_path"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "write_file",
      description: "Create or overwrite a file with UTF-8 content (creates parent directories and snapshots for /rewind).",
      parameters: {
        type: "object",
        properties: { file_path: { type: "string" }, content: { type: "string" } },
        required: ["file_path", "content"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "edit_file",
      description: "Replace exact target substring in an existing file.",
      parameters: {
        type: "object",
        properties: {
          file_path: { type: "string" },
          target: { type: "string" },
          replacement: { type: "string" }
        },
        required: ["file_path", "target", "replacement"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "multi_edit",
      description: "Apply multiple atomic {target, replacement} edits to one file.",
      parameters: {
        type: "object",
        properties: {
          file_path: { type: "string" },
          edits: {
            type: "array",
            items: {
              type: "object",
              properties: { target: { type: "string" }, replacement: { type: "string" } },
              required: ["target", "replacement"]
            }
          }
        },
        required: ["file_path", "edits"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "delete_file",
      description: "Delete a file (snapshotted so /rewind can restore it).",
      parameters: {
        type: "object",
        properties: { file_path: { type: "string" } },
        required: ["file_path"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "list_dir",
      description: "List entries inside a directory.",
      parameters: { type: "object", properties: { dir: { type: "string" } } }
    }
  },
  {
    type: "function",
    function: {
      name: "tree_view",
      description: "Show recursive directory tree (ignores node_modules and .git).",
      parameters: {
        type: "object",
        properties: { dir: { type: "string" }, max_depth: { type: "integer" } }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "glob_files",
      description: "Find file paths matching a glob pattern like '**/*.js' or 'src/*.ts'.",
      parameters: {
        type: "object",
        properties: { pattern: { type: "string" }, dir: { type: "string" } },
        required: ["pattern"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "grep_search",
      description: "Search file contents for substring or regex across workspace.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string" },
          dir: { type: "string" },
          regex: { type: "boolean" },
          include: { type: "string" }
        },
        required: ["query"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "run_command",
      description: "Execute a shell command in the primary working directory and return stdout/stderr.",
      parameters: {
        type: "object",
        properties: { command: { type: "string" }, timeout_ms: { type: "integer" } },
        required: ["command"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "bg_start",
      description: "Start a long-running background shell command (servers, watchers, builds) and return its task_id.",
      parameters: {
        type: "object",
        properties: { command: { type: "string" }, label: { type: "string" } },
        required: ["command"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "bg_status",
      description: "List all background tasks or inspect the recent log of one task_id.",
      parameters: { type: "object", properties: { task_id: { type: "string" } } }
    }
  },
  {
    type: "function",
    function: {
      name: "bg_stop",
      description: "Terminate a running background task by task_id.",
      parameters: { type: "object", properties: { task_id: { type: "string" } }, required: ["task_id"] }
    }
  },
  {
    type: "function",
    function: {
      name: "git_status",
      description: "Show concise git branch status and last 5 commits.",
      parameters: { type: "object", properties: {} }
    }
  },
  {
    type: "function",
    function: {
      name: "git_diff",
      description: "Show git diff (optional staged=true or specific file_path).",
      parameters: {
        type: "object",
        properties: { staged: { type: "boolean" }, file_path: { type: "string" } }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "web_fetch",
      description: "Fetch an HTTP/HTTPS URL and return clean text/markdown content (up to 24KB).",
      parameters: { type: "object", properties: { url: { type: "string" } }, required: ["url"] }
    }
  },
  {
    type: "function",
    function: {
      name: "todo_write",
      description: "Replace the session task checklist with items [{id, text, status: pending|in_progress|done}].",
      parameters: {
        type: "object",
        properties: {
          items: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                text: { type: "string" },
                status: { type: "string" }
              },
              required: ["text", "status"]
            }
          }
        },
        required: ["items"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "todo_list",
      description: "Read the current session task checklist.",
      parameters: { type: "object", properties: {} }
    }
  },
  {
    type: "function",
    function: {
      name: "list_skills",
      description: "List all 121+ local CloudCode pro skills (.md guides for Roblox Luau, UI, VFX, 3D, Blender, workflows).",
      parameters: {
        type: "object",
        properties: { filter: { type: "string", description: "Optional keyword filter (e.g. 'roblox', 'blender', 'ui')" } }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "read_skill",
      description: "Load the full instructions of a local CloudCode skill by name or keyword before implementing.",
      parameters: {
        type: "object",
        properties: { name: { type: "string", description: "Skill filename or keyword (e.g. 'roblox-code-networking')" } },
        required: ["name"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "memory_save",
      description: "Save a durable project insight, preference, or fact to persistent MEMORY.md.",
      parameters: {
        type: "object",
        properties: { note: { type: "string" }, section: { type: "string" } },
        required: ["note"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "spawn_subagent",
      description: "Delegate a focused sub-task to an isolated subagent with its own context window.",
      parameters: {
        type: "object",
        properties: {
          role: { type: "string" },
          task: { type: "string" },
          read_only: { type: "boolean" },
          model: { type: "string" }
        },
        required: ["role", "task"]
      }
    }
  }
];

function globToRegex(glob) {
  let re = "^";
  const str = String(glob || "*").replace(/\\/g, "/");
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === "*") {
      if (str[i + 1] === "*") {
        if (str[i + 2] === "/") {
          re += "(?:.+/)?";
          i += 2;
        } else {
          re += ".*";
          i += 1;
        }
      } else {
        re += "[^/]*";
      }
    } else if (ch === "?") {
      re += "[^/]";
    } else if ("+.^$|()[]{}\\".includes(ch)) {
      re += "\\" + ch;
    } else {
      re += ch;
    }
  }
  return new RegExp(re + "$");
}

function walkFiles(baseDir, onFile, maxDepth, depth) {
  if (depth > maxDepth) return;
  let entries = [];
  try { entries = fs.readdirSync(baseDir, { withFileTypes: true }); } catch (_) { return; }
  for (const e of entries) {
    if (e.name === "node_modules" || e.name === ".git") continue;
    const full = path.join(baseDir, e.name);
    if (e.isDirectory()) {
      walkFiles(full, onFile, maxDepth, depth + 1);
    } else if (e.isFile()) {
      if (onFile(full) === false) return;
    }
  }
}

function fetchUrl(targetUrl, redirectsLeft) {
  return new Promise((resolve, reject) => {
    const left = typeof redirectsLeft === "number" ? redirectsLeft : 4;
    let parsed;
    try { parsed = new URL(targetUrl); } catch (e) { return reject(new Error("Invalid URL")); }
    const mod = parsed.protocol === "http:" ? http : https;
    const req = mod.get(targetUrl, {
      headers: { "User-Agent": "CloudCode-CLI/2.0" },
      timeout: 20000
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && left > 0) {
        const nextUrl = new URL(res.headers.location, targetUrl).toString();
        res.resume();
        return resolve(fetchUrl(nextUrl, left - 1));
      }
      const chunks = [];
      let bytes = 0;
      res.on("data", (d) => {
        if (bytes < 256 * 1024) {
          chunks.push(d);
          bytes += d.length;
        }
      });
      res.on("end", () => {
        const raw = Buffer.concat(chunks).toString("utf8");
        const ct = String(res.headers["content-type"] || "");
        let text = raw;
        if (ct.includes("html") || /<html/i.test(raw.slice(0, 400))) {
          text = raw
            .replace(/<script[\s\S]*?<\/script>/gi, " ")
            .replace(/<style[\s\S]*?<\/style>/gi, " ")
            .replace(/<[^>]+>/g, " ")
            .replace(/&nbsp;/g, " ")
            .replace(/&amp;/g, "&")
            .replace(/&lt;/g, "<")
            .replace(/&gt;/g, ">")
            .replace(/\s+/g, " ")
            .trim();
        }
        resolve({ status: res.statusCode, text: text.slice(0, 24000) });
      });
    });
    req.on("timeout", () => req.destroy(new Error("web_fetch timed out")));
    req.on("error", reject);
  });
}

class ToolExecutor {
  constructor({ permMgr, sessionMgr, api, getModel, getEffort }) {
    this.permMgr = permMgr;
    this.sessionMgr = sessionMgr;
    this.api = api;
    this.getModel = getModel || (() => "auto");
    this.getEffort = getEffort || (() => "med");
    this.bgTasks = new Map();
    this.bgSeq = 1;
  }

  getSchemas(readOnly) {
    if (!readOnly) return TOOL_SCHEMAS;
    const roNames = new Set([
      "read_file", "list_dir", "tree_view", "glob_files", "grep_search",
      "git_status", "git_diff", "todo_list", "bg_status"
    ]);
    return TOOL_SCHEMAS.filter((s) => roNames.has(s.function.name));
  }

  async execute(rl, name, rawArgs, opts) {
    const options = opts || {};
    let args = {};
    if (rawArgs && typeof rawArgs === "object") args = rawArgs;
    else {
      try { args = JSON.parse(String(rawArgs || "{}")); } catch (_) { args = {}; }
    }

    if (options.readOnly && ["write_file", "edit_file", "multi_edit", "delete_file", "run_command", "bg_start"].includes(name)) {
      return `BLOCKED: Subagent is read-only and cannot invoke ${name}.`;
    }

    const perm = await this.permMgr.check(rl, name, args);
    if (!perm.allowed) {
      return `PERMISSION DENIED: ${perm.reason}`;
    }

    try {
      switch (name) {
        case "read_file": {
          const target = this.permMgr.resolvePath(args.file_path);
          const raw = fs.readFileSync(target, "utf8");
          const lines = raw.split(/\r?\n/);
          const start = Math.max(1, Number(args.start_line || 1));
          const end = args.end_line ? Math.min(lines.length, Number(args.end_line)) : lines.length;
          const out = [];
          for (let i = start - 1; i < end; i++) {
            out.push(`${i + 1}: ${lines[i]}`);
          }
          const joined = out.join("\n");
          return joined.length > 32000 ? joined.slice(0, 32000) + "\n...[truncated]" : joined;
        }

        case "write_file": {
          const target = this.permMgr.resolvePath(args.file_path);
          if (this.sessionMgr) this.sessionMgr.snapshotFile(target);
          ensureDir(path.dirname(target));
          const content = String(args.content || "");
          fs.writeFileSync(target, content, "utf8");
          return `Wrote ${Buffer.byteLength(content, "utf8")} bytes to ${args.file_path}`;
        }

        case "edit_file": {
          const target = this.permMgr.resolvePath(args.file_path);
          const cur = fs.readFileSync(target, "utf8");
          if (!cur.includes(args.target)) return `ERROR: Target text not found in ${args.file_path}`;
          if (this.sessionMgr) this.sessionMgr.snapshotFile(target);
          const next = cur.split(args.target).join(String(args.replacement || ""));
          fs.writeFileSync(target, next, "utf8");
          return `Edited ${args.file_path}`;
        }

        case "multi_edit": {
          const target = this.permMgr.resolvePath(args.file_path);
          let cur = fs.readFileSync(target, "utf8");
          const edits = Array.isArray(args.edits) ? args.edits : [];
          if (!edits.length) return "ERROR: edits array is empty.";
          for (let i = 0; i < edits.length; i++) {
            if (!cur.includes(edits[i].target)) {
              return `ERROR: Edit #${i + 1} target not found in ${args.file_path}`;
            }
          }
          if (this.sessionMgr) this.sessionMgr.snapshotFile(target);
          for (const ed of edits) {
            cur = cur.split(ed.target).join(String(ed.replacement || ""));
          }
          fs.writeFileSync(target, cur, "utf8");
          return `Applied ${edits.length} edits to ${args.file_path}`;
        }

        case "delete_file": {
          const target = this.permMgr.resolvePath(args.file_path);
          if (!fs.existsSync(target)) return `ERROR: File does not exist: ${args.file_path}`;
          if (this.sessionMgr) this.sessionMgr.snapshotFile(target);
          fs.unlinkSync(target);
          return `Deleted ${args.file_path} (snapshotted for /rewind)`;
        }

        case "list_dir": {
          const target = this.permMgr.resolvePath(args.dir || ".");
          const entries = fs.readdirSync(target, { withFileTypes: true }).slice(0, 150);
          return entries.map((e) => (e.isDirectory() ? `[DIR]  ${e.name}` : `[FILE] ${e.name}`)).join("\n") || "(empty directory)";
        }

        case "tree_view": {
          const root = this.permMgr.resolvePath(args.dir || ".");
          const maxDepth = Math.min(5, Math.max(1, Number(args.max_depth || 3)));
          const lines = [path.basename(root) + "/"];
          const build = (dir, prefix, depth) => {
            if (depth > maxDepth || lines.length >= 220) return;
            let items = [];
            try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
            items = items.filter((e) => e.name !== "node_modules" && e.name !== ".git").slice(0, 40);
            items.forEach((e, idx) => {
              if (lines.length >= 220) return;
              const last = idx === items.length - 1;
              const branch = last ? "`-- " : "|-- ";
              lines.push(`${prefix}${branch}${e.name}${e.isDirectory() ? "/" : ""}`);
              if (e.isDirectory()) build(path.join(dir, e.name), prefix + (last ? "    " : "|   "), depth + 1);
            });
          };
          build(root, "", 1);
          return lines.join("\n");
        }

        case "glob_files": {
          const base = this.permMgr.resolvePath(args.dir || ".");
          const matcher = globToRegex(args.pattern);
          const matches = [];
          walkFiles(base, (full) => {
            const rel = path.relative(base, full).replace(/\\/g, "/");
            if (matcher.test(rel) || matcher.test(path.basename(full))) {
              matches.push(rel);
            }
            return matches.length < 150;
          }, 8, 0);
          return matches.join("\n") || "No files matched pattern.";
        }

        case "grep_search": {
          const base = this.permMgr.resolvePath(args.dir || ".");
          const q = String(args.query || "");
          if (!q) return "ERROR: query is required.";
          const re = args.regex ? new RegExp(q) : null;
          const inc = args.include ? globToRegex(args.include) : null;
          const hits = [];
          walkFiles(base, (full) => {
            const rel = path.relative(this.permMgr.primaryDir, full).replace(/\\/g, "/");
            if (inc && !inc.test(rel) && !inc.test(path.basename(full))) return true;
            try {
              const st = fs.statSync(full);
              if (st.size > 512 * 1024) return true;
              const lines = fs.readFileSync(full, "utf8").split(/\r?\n/);
              for (let i = 0; i < lines.length; i++) {
                const matched = re ? re.test(lines[i]) : lines[i].includes(q);
                if (matched) {
                  hits.push(`${rel}:${i + 1}: ${lines[i].trim().slice(0, 140)}`);
                  if (hits.length >= 60) return false;
                }
              }
            } catch (_) {}
            return true;
          }, 7, 0);
          return hits.join("\n") || "No matches found.";
        }

        case "run_command": {
          const cmd = String(args.command || "").trim();
          if (!cmd) return "ERROR: empty command.";
          const tMs = Math.min(180000, Math.max(2000, Number(args.timeout_ms || 45000)));
          const out = execSync(cmd, {
            cwd: this.permMgr.primaryDir,
            encoding: "utf8",
            timeout: tMs,
            stdio: ["pipe", "pipe", "pipe"]
          });
          return out.length > 16000 ? out.slice(0, 16000) + "\n...[truncated]" : (out || "(exit 0, no output)");
        }

        case "bg_start": {
          const cmd = String(args.command || "").trim();
          if (!cmd) return "ERROR: command required.";
          const id = `bg_${this.bgSeq++}`;
          const logFile = path.join(os.tmpdir(), `cloudcode_${id}_${Date.now()}.log`);
          const outFd = fs.openSync(logFile, "a");
          const child = spawn(cmd, {
            cwd: this.permMgr.primaryDir,
            shell: true,
            detached: false,
            stdio: ["ignore", outFd, outFd]
          });
          const rec = {
            id,
            label: args.label || cmd.slice(0, 48),
            command: cmd,
            pid: child.pid,
            logFile,
            status: "running",
            exitCode: null,
            startedAt: new Date().toISOString(),
            child
          };
          child.on("exit", (code) => {
            rec.status = code === 0 ? "exited(0)" : `exited(${code})`;
            rec.exitCode = code;
            try { fs.closeSync(outFd); } catch (_) {}
          });
          this.bgTasks.set(id, rec);
          return `Started background task ${id} (PID ${child.pid}). Log: ${logFile}`;
        }

        case "bg_status": {
          if (args.task_id) {
            const rec = this.bgTasks.get(args.task_id);
            if (!rec) return `No background task ${args.task_id}`;
            let logTail = "(no output yet)";
            try {
              const txt = fs.readFileSync(rec.logFile, "utf8");
              logTail = txt.slice(-6000) || "(empty log)";
            } catch (_) {}
            return `Task ${rec.id} [${rec.status}] PID=${rec.pid} CMD="${rec.command}"\n--- LOG TAIL ---\n${logTail}`;
          }
          if (!this.bgTasks.size) return "No background tasks in this session.";
          return Array.from(this.bgTasks.values())
            .map((r) => `${r.id} | ${r.status} | PID ${r.pid} | ${r.label}`)
            .join("\n");
        }

        case "bg_stop": {
          const rec = this.bgTasks.get(args.task_id);
          if (!rec) return `No background task ${args.task_id}`;
          try {
            rec.child.kill("SIGTERM");
            rec.status = "stopped";
          } catch (e) {
            return `Failed to stop ${args.task_id}: ${e.message}`;
          }
          return `Stopped background task ${args.task_id} (PID ${rec.pid}).`;
        }

        case "git_status": {
          const st = execSync("git status -sb", { cwd: this.permMgr.primaryDir, encoding: "utf8", timeout: 10000 });
          let log = "";
          try { log = execSync("git log -n 5 --oneline", { cwd: this.permMgr.primaryDir, encoding: "utf8", timeout: 10000 }); } catch (_) {}
          return `${st.trim()}\n\nRecent commits:\n${log.trim()}`;
        }

        case "git_diff": {
          const flag = args.staged ? "--staged " : "";
          const fp = args.file_path ? `-- "${String(args.file_path).replace(/"/g, '\\"')}"` : "";
          const out = execSync(`git diff ${flag}${fp}`, { cwd: this.permMgr.primaryDir, encoding: "utf8", timeout: 15000 });
          return out ? (out.length > 20000 ? out.slice(0, 20000) + "\n...[truncated]" : out) : "(no diff)";
        }

        case "web_fetch": {
          const res = await fetchUrl(String(args.url || ""));
          return `HTTP ${res.status}\n${res.text}`;
        }

        case "todo_write": {
          const items = Array.isArray(args.items) ? args.items.map((it, idx) => ({
            id: String(it.id || idx + 1),
            text: String(it.text || ""),
            status: ["pending", "in_progress", "done"].includes(it.status) ? it.status : "pending"
          })) : [];
          if (this.sessionMgr) this.sessionMgr.todos = items;
          return `Updated ${items.length} todo item(s).`;
        }

        case "todo_list": {
          const items = (this.sessionMgr && this.sessionMgr.todos) || [];
          if (!items.length) return "(todo list is empty)";
          return items.map((t) => `[${t.status === "done" ? "x" : t.status === "in_progress" ? "~" : " "}] #${t.id} ${t.text}`).join("\n");
        }

        case "list_skills": {
          const candidates = [
            path.join(this.permMgr.primaryDir, "skills"),
            path.join(__dirname, "..", "..", "CloudCode Source", "skills"),
            path.join(__dirname, "..", "..", "CloudCode Windows", "skills"),
            path.join(__dirname, "..", "..", "CloudCode Mac", "skills")
          ];
          const sDir = candidates.find((d) => fs.existsSync(d) && fs.statSync(d).isDirectory());
          if (!sDir) return "No skills directory found.";
          const flt = String(args.filter || "").toLowerCase().trim();
          const list = fs.readdirSync(sDir).filter((f) => f.endsWith(".md") && (!flt || f.toLowerCase().includes(flt))).sort();
          return `Skills (${list.length} in ${sDir}):\n` + list.map((f) => f.replace(/\.md$/, "")).join("\n");
        }

        case "read_skill": {
          const q = String(args.name || "").toLowerCase().trim();
          if (!q) return "ERROR: name is required.";
          const candidates = [
            path.join(this.permMgr.primaryDir, "skills"),
            path.join(__dirname, "..", "..", "CloudCode Source", "skills"),
            path.join(__dirname, "..", "..", "CloudCode Windows", "skills"),
            path.join(__dirname, "..", "..", "CloudCode Mac", "skills")
          ];
          const sDir = candidates.find((d) => fs.existsSync(d) && fs.statSync(d).isDirectory());
          if (!sDir) return "No skills directory found.";
          const files = fs.readdirSync(sDir).filter((f) => f.endsWith(".md"));
          const hit = files.find((f) => f.toLowerCase() === q || f.toLowerCase() === `${q}.md`) || files.find((f) => f.toLowerCase().includes(q));
          if (!hit) return `ERROR: Skill not found matching "${q}". Call list_skills first.`;
          return fs.readFileSync(path.join(sDir, hit), "utf8").slice(0, 14000);
        }

        case "memory_save": {
          const paths = getProjectPaths(this.permMgr.primaryDir);
          ensureDir(paths.memoryDir);
          const section = String(args.section || "Notes").trim();
          const note = String(args.note || "").trim();
          if (!note) return "ERROR: note cannot be empty.";
          const line = `- [${section}] (${new Date().toISOString().slice(0, 10)}) ${note}\n`;
          fs.appendFileSync(paths.memoryFile, line, "utf8");
          return `Saved to persistent memory (${paths.memoryFile}).`;
        }

        case "spawn_subagent": {
          const role = String(args.role || "Worker").trim();
          const task = String(args.task || "").trim();
          if (!task) return "ERROR: task is required.";
          const ro = Boolean(args.read_only);
          const subModel = args.model || this.getModel();
          const eff = EFFORT[this.getEffort()] || EFFORT.med;
          const msgs = [
            {
              role: "system",
              content: `You are subagent "${role}" in workspace ${this.permMgr.primaryDir}. Complete the delegated task concisely and accurately using available tools. ${eff.hint}`
            },
            { role: "user", content: task }
          ];
          const schemas = this.getSchemas(ro).filter((s) => s.function.name !== "spawn_subagent");
          console.log(`${C.magenta}[SUBAGENT · ${role}] started (${ro ? "read-only" : "read/write"})...${C.reset}`);
          for (let step = 0; step < 6; step++) {
            const resp = await this.api.postChat({
              model: subModel,
              max_tokens: eff.maxTokens,
              temperature: eff.temp,
              messages: msgs,
              tools: schemas,
              tool_choice: "auto"
            });
            if (resp.status !== 200 || !resp.json || !resp.json.choices) {
              return `Subagent ${role} API error HTTP ${resp.status}`;
            }
            const m = resp.json.choices[0].message || {};
            const tcs = Array.isArray(m.tool_calls) ? m.tool_calls : [];
            if (tcs.length > 0) {
              msgs.push({ role: "assistant", content: m.content || "", tool_calls: tcs });
              for (const tc of tcs) {
                const fn = tc.function && tc.function.name;
                const fArgs = tc.function && tc.function.arguments;
                console.log(`${C.dim}  [${role}] tool: ${fn}${C.reset}`);
                const res = await this.execute(rl, fn, fArgs, { readOnly: ro });
                msgs.push({ role: "tool", tool_call_id: tc.id, content: String(res) });
              }
              continue;
            }
            const out = (m.content || m.reasoning_content || m.reasoning || "").trim();
            console.log(`${C.magenta}[SUBAGENT · ${role}] done.${C.reset}`);
            return out || "(subagent returned empty response)";
          }
          return `Subagent ${role} reached max steps.`;
        }

        default:
          return `Unknown tool: ${name}`;
      }
    } catch (err) {
      const out = [err.stdout, err.stderr, err.message].filter(Boolean).join("\n");
      return `ERROR: ${String(out).slice(0, 4000)}`;
    }
  }
}

module.exports = { TOOL_SCHEMAS, ToolExecutor };
