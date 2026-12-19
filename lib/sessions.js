// CloudCode CLI v2.0 — Session Persistence, JSONL Transcripts, Checkpoints & Rewind
"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { getProjectPaths, ensureDir } = require("./config");

function newId(prefix) {
  const rand = crypto.randomBytes(4).toString("hex");
  return `${prefix || "sess"}_${Date.now().toString(36)}_${rand}`;
}

function readIndex(sessionsFile) {
  try {
    if (!fs.existsSync(sessionsFile)) return [];
    const data = JSON.parse(fs.readFileSync(sessionsFile, "utf8"));
    return Array.isArray(data) ? data : [];
  } catch (_) {
    return [];
  }
}

function writeIndex(sessionsFile, list) {
  ensureDir(path.dirname(sessionsFile));
  fs.writeFileSync(sessionsFile, JSON.stringify(list, null, 2), "utf8");
}

class SessionManager {
  constructor(opts) {
    const options = opts || {};
    this.cwd = path.resolve(options.cwd || process.cwd());
    this.persist = options.persist !== false;
    this.paths = getProjectPaths(this.cwd);
    this.sessionId = null;
    this.sessionName = "";
    this.transcriptFile = null;
    this.messages = [];
    this.checkpoints = [];
    this.activeTurn = null;
    this.todos = [];
    this.model = options.model || "auto";
  }

  _initDirs() {
    if (!this.persist) return;
    ensureDir(this.paths.projectDir);
    ensureDir(this.paths.checkpointsDir);
    ensureDir(this.paths.memoryDir);
    ensureDir(this.paths.swarmsDir);
  }

  createSession({ model, name } = {}) {
    this._initDirs();
    this.sessionId = newId("cc");
    this.model = model || this.model || "auto";
    this.sessionName = String(name || "").trim();
    this.messages = [];
    this.checkpoints = [];
    this.todos = [];
    this.transcriptFile = path.join(this.paths.projectDir, `${this.sessionId}.jsonl`);

    if (this.persist) {
      const idx = readIndex(this.paths.sessionsFile);
      const now = new Date().toISOString();
      idx.unshift({
        id: this.sessionId,
        name: this.sessionName || `Session ${idx.length + 1}`,
        cwd: this.cwd,
        model: this.model,
        createdAt: now,
        updatedAt: now,
        turns: 0,
        preview: ""
      });
      writeIndex(this.paths.sessionsFile, idx.slice(0, 100));
    }
    return this.sessionId;
  }

  static listSessionsForCwd(cwd) {
    const paths = getProjectPaths(cwd);
    return readIndex(paths.sessionsFile);
  }

  loadSession(idOrIndexOrName) {
    const list = readIndex(this.paths.sessionsFile);
    if (!list.length) return null;

    let meta = null;
    const key = String(idOrIndexOrName || "").trim();
    if (!key) {
      meta = list[0];
    } else if (/^\d+$/.test(key)) {
      const idx = parseInt(key, 10) - 1;
      if (idx >= 0 && idx < list.length) meta = list[idx];
    }
    if (!meta && key) {
      meta = list.find((s) => s.id === key || s.id.startsWith(key) || (s.name && s.name.toLowerCase() === key.toLowerCase()));
    }
    if (!meta) return null;

    this.sessionId = meta.id;
    this.sessionName = meta.name || meta.id;
    this.model = meta.model || this.model;
    this.transcriptFile = path.join(this.paths.projectDir, `${this.sessionId}.jsonl`);
    this.messages = [];
    this.checkpoints = [];

    if (fs.existsSync(this.transcriptFile)) {
      const lines = fs.readFileSync(this.transcriptFile, "utf8").split(/\r?\n/).filter(Boolean);
      for (const line of lines) {
        try {
          const entry = JSON.parse(line);
          if (entry && entry.role) this.messages.push(entry);
        } catch (_) {}
      }
    }

    const cpDir = path.join(this.paths.checkpointsDir, this.sessionId);
    if (fs.existsSync(cpDir)) {
      const files = fs.readdirSync(cpDir).filter((f) => f.endsWith(".json")).sort();
      for (const f of files) {
        try {
          const cp = JSON.parse(fs.readFileSync(path.join(cpDir, f), "utf8"));
          if (cp && typeof cp.turn === "number") this.checkpoints.push(cp);
        } catch (_) {}
      }
    }
    this.checkpoints.sort((a, b) => a.turn - b.turn);
    return meta;
  }

  forkFromCurrent(newName) {
    const oldMessages = this.messages.map((m) => JSON.parse(JSON.stringify(m)));
    const oldTodos = this.todos.map((t) => JSON.parse(JSON.stringify(t)));
    const newIdVal = this.createSession({ model: this.model, name: newName || `${this.sessionName || "fork"} (branch)` });
    for (const m of oldMessages) {
      this.appendMessage(m);
    }
    this.todos = oldTodos;
    return newIdVal;
  }

  rename(newName) {
    this.sessionName = String(newName || "").trim();
    if (!this.persist || !this.sessionId) return;
    const list = readIndex(this.paths.sessionsFile);
    const hit = list.find((s) => s.id === this.sessionId);
    if (hit) {
      hit.name = this.sessionName;
      hit.updatedAt = new Date().toISOString();
      writeIndex(this.paths.sessionsFile, list);
    }
  }

  appendMessage(msg) {
    const entry = Object.assign({ ts: new Date().toISOString() }, msg);
    this.messages.push(entry);
    if (!this.persist || !this.sessionId) return;

    this._initDirs();
    fs.appendFileSync(this.transcriptFile, JSON.stringify(entry) + "\n", "utf8");

    const list = readIndex(this.paths.sessionsFile);
    const hit = list.find((s) => s.id === this.sessionId);
    if (hit) {
      hit.updatedAt = entry.ts;
      hit.model = this.model;
      if (msg.role === "user") {
        hit.turns = (hit.turns || 0) + 1;
        if (!hit.preview) hit.preview = String(msg.content || "").replace(/\s+/g, " ").slice(0, 72);
      }
      writeIndex(this.paths.sessionsFile, list);
    }
  }

  replaceMessages(nextMessages) {
    this.messages = Array.isArray(nextMessages) ? nextMessages : [];
    if (!this.persist || !this.sessionId) return;
    this._initDirs();
    const lines = this.messages.map((m) => JSON.stringify(m)).join("\n");
    fs.writeFileSync(this.transcriptFile, lines ? lines + "\n" : "", "utf8");
  }

  // --- Checkpointing & Rewind ---

  beginTurn(promptText) {
    const turn = (this.checkpoints.length > 0 ? this.checkpoints[this.checkpoints.length - 1].turn + 1 : 1);
    const msgIndex = this.messages.length;
    this.activeTurn = {
      turn,
      ts: new Date().toISOString(),
      prompt: String(promptText || "").slice(0, 80),
      msgIndex,
      files: {}
    };
    return this.activeTurn;
  }

  snapshotFile(absPath) {
    if (!this.activeTurn) return;
    const resolved = path.resolve(absPath);
    if (this.activeTurn.files[resolved]) return; // already snapshotted before first edit in this turn
    let existed = false;
    let content = "";
    try {
      if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
        existed = true;
        content = fs.readFileSync(resolved, "utf8");
      }
    } catch (_) {}
    this.activeTurn.files[resolved] = { existed, content };
  }

  commitTurn() {
    if (!this.activeTurn) return null;
    const cp = this.activeTurn;
    this.activeTurn = null;
    this.checkpoints.push(cp);
    if (this.checkpoints.length > 100) this.checkpoints = this.checkpoints.slice(-100);

    if (this.persist && this.sessionId) {
      const cpDir = path.join(this.paths.checkpointsDir, this.sessionId);
      ensureDir(cpDir);
      const fname = `turn-${String(cp.turn).padStart(4, "0")}.json`;
      fs.writeFileSync(path.join(cpDir, fname), JSON.stringify(cp), "utf8");
    }
    return cp;
  }

  rewindTo(turnNumber, scope) {
    const mode = scope || "both"; // both | code | chat
    const idx = this.checkpoints.findIndex((c) => c.turn === turnNumber);
    if (idx === -1) throw new Error(`Checkpoint turn ${turnNumber} not found.`);

    const targetCp = this.checkpoints[idx];
    const revertedFiles = [];

    if (mode === "both" || mode === "code") {
      // Restore files backwards from newest checkpoint down to targetCp (inclusive)
      for (let i = this.checkpoints.length - 1; i >= idx; i--) {
        const cp = this.checkpoints[i];
        for (const absPath of Object.keys(cp.files || {})) {
          const snap = cp.files[absPath];
          try {
            if (snap.existed) {
              ensureDir(path.dirname(absPath));
              fs.writeFileSync(absPath, snap.content, "utf8");
            } else if (fs.existsSync(absPath)) {
              fs.unlinkSync(absPath);
            }
            if (!revertedFiles.includes(absPath)) revertedFiles.push(absPath);
          } catch (_) {}
        }
      }
    }

    if (mode === "both" || mode === "chat") {
      const trimmed = this.messages.slice(0, targetCp.msgIndex);
      this.replaceMessages(trimmed);
      // Remove discarded checkpoints
      const discarded = this.checkpoints.slice(idx);
      this.checkpoints = this.checkpoints.slice(0, idx);
      if (this.persist && this.sessionId) {
        const cpDir = path.join(this.paths.checkpointsDir, this.sessionId);
        for (const d of discarded) {
          const fname = path.join(cpDir, `turn-${String(d.turn).padStart(4, "0")}.json`);
          try { if (fs.existsSync(fname)) fs.unlinkSync(fname); } catch (_) {}
        }
      }
    }

    return { turn: targetCp.turn, scope: mode, revertedFiles };
  }

  exportMarkdown(outPath) {
    const target = path.resolve(this.cwd, outPath || `cloudcode-export-${this.sessionId || "session"}.md`);
    const lines = [
      `# CloudCode CLI Session Export`,
      `- **Session ID**: \`${this.sessionId || "ephemeral"}\``,
      `- **Name**: ${this.sessionName || "Untitled"}`,
      `- **Workspace**: \`${this.cwd}\``,
      `- **Model**: \`${this.model}\``,
      `- **Exported**: ${new Date().toISOString()}`,
      ""
    ];
    for (const m of this.messages) {
      if (m.role === "user") {
        lines.push(`## User`, String(m.content || ""), "");
      } else if (m.role === "assistant") {
        if (m.content) lines.push(`## Assistant`, String(m.content || ""), "");
        if (Array.isArray(m.tool_calls) && m.tool_calls.length) {
          lines.push(`> Tool calls: ${m.tool_calls.map((t) => t.function && t.function.name).join(", ")}`, "");
        }
      } else if (m.role === "tool") {
        lines.push(`### Tool Output`, "```text", String(m.content || "").slice(0, 2000), "```", "");
      }
    }
    ensureDir(path.dirname(target));
    fs.writeFileSync(target, lines.join("\n"), "utf8");
    return target;
  }
}

module.exports = { SessionManager };
