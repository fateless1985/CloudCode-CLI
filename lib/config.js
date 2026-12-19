// CloudCode CLI v2.0 — Configuration, Storage Paths, and Project Context Loader
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");

const VERSION = "2.0.0";
const WORKER_URL = process.env.CLOUDCODE_WORKER_URL || "https://cloudcode-worker.fateless1985.workers.dev/v1/chat/completions";
const WORKER_SECRET = process.env.CLOUDCODE_SECRET || "77_6758678jghgrh_=4765";

const MODELS = [
  "auto",
  "nemotron-3.5-bolt",
  "poolside-laguna-xs",
  "qwen-3.8-27b-groq",
  "gpt-oss-120b-groq",
  "nemotron-3.5-super-vl",
  "nemotron-3.5-lightning",
  "mistral-large-4-1t",
  "inkling-2-mini",
  "inkling-2-small",
  "step-5-preview",
  "nemotron-3-nano-omni",
  "minimax-m3.1-flash",
  "gemini-flash-lite",
  "qwen-3.8-27b-cf",
  "nemotron-3-ultra-550b",
  "kimi-k3.1-pro",
  "glm-5.3-flash",
  "gemma-4-31b"
];

const EFFORT = {
  low:   { maxTokens: 1024, temp: 0.35, hint: "Be brief and direct." },
  med:   { maxTokens: 2560, temp: 0.55, hint: "" },
  high:  { maxTokens: 4096, temp: 0.45, hint: "Reason carefully through edge cases and architecture." },
  xhigh: { maxTokens: 6144, temp: 0.40, hint: "Think step-by-step, verify edits, and run tests." },
  max:   { maxTokens: 8192, temp: 0.30, hint: "Maximum reasoning depth: plan thoroughly, implement cleanly, and verify." }
};

const C = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  cyan: "\x1b[36m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  red: "\x1b[31m",
  magenta: "\x1b[35m",
  blue: "\x1b[34m",
  white: "\x1b[37m"
};

function getConfigRoot() {
  return process.env.CLOUDCODE_CONFIG_DIR
    ? path.resolve(process.env.CLOUDCODE_CONFIG_DIR)
    : path.join(os.homedir(), ".cloudcode-cli");
}

function getProjectSlug(cwd) {
  const resolved = path.resolve(cwd || process.cwd());
  const hash = crypto.createHash("sha1").update(resolved).digest("hex").slice(0, 12);
  const base = path.basename(resolved).replace(/[^a-zA-Z0-9._-]/g, "_") || "root";
  return `${hash}-${base.slice(0, 40)}`;
}

function getProjectDir(cwd) {
  return path.join(getConfigRoot(), "projects", getProjectSlug(cwd));
}

function getProjectPaths(cwd) {
  const root = getConfigRoot();
  const projectDir = getProjectDir(cwd);
  return {
    root,
    settingsFile: path.join(root, "settings.json"),
    userInstructionsFile: path.join(root, "CLOUDCODE.md"),
    projectDir,
    sessionsFile: path.join(projectDir, "sessions.json"),
    checkpointsDir: path.join(projectDir, "checkpoints"),
    memoryDir: path.join(projectDir, "memory"),
    memoryFile: path.join(projectDir, "memory", "MEMORY.md"),
    swarmsDir: path.join(projectDir, "swarms")
  };
}

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function loadSettings() {
  const file = path.join(getConfigRoot(), "settings.json");
  const defaults = {
    model: "auto",
    effort: "med",
    permissionMode: "default",
    allowRules: [],
    denyRules: []
  };
  try {
    if (!fs.existsSync(file)) return defaults;
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    return Object.assign({}, defaults, parsed || {});
  } catch (_) {
    return defaults;
  }
}

function saveSettings(nextSettings) {
  const root = getConfigRoot();
  ensureDir(root);
  const file = path.join(root, "settings.json");
  fs.writeFileSync(file, JSON.stringify(nextSettings, null, 2), "utf8");
}

function safeReadCap(filePath, maxChars) {
  try {
    if (!fs.existsSync(filePath)) return "";
    const st = fs.statSync(filePath);
    if (!st.isFile()) return "";
    const txt = fs.readFileSync(filePath, "utf8");
    return txt.length > maxChars ? txt.slice(0, maxChars) + "\n...[truncated]" : txt;
  } catch (_) {
    return "";
  }
}

function loadProjectContext(cwd) {
  const paths = getProjectPaths(cwd);
  const resolvedCwd = path.resolve(cwd || process.cwd());
  const sections = [];
  let totalChars = 0;
  const MAX_TOTAL = 24000;

  function addSection(label, content) {
    const clean = String(content || "").trim();
    if (!clean || totalChars >= MAX_TOTAL) return;
    const remaining = MAX_TOTAL - totalChars;
    const clipped = clean.length > remaining ? clean.slice(0, remaining) + "\n...[clipped]" : clean;
    sections.push(`## ${label}\n${clipped}`);
    totalChars += clipped.length;
  }

  addSection("Global User Instructions (~/.cloudcode-cli/CLOUDCODE.md)", safeReadCap(paths.userInstructionsFile, 6000));
  addSection("Project CLOUDCODE.md", safeReadCap(path.join(resolvedCwd, "CLOUDCODE.md"), 6000));
  addSection("Project CLAUDE.md", safeReadCap(path.join(resolvedCwd, "CLAUDE.md"), 6000));
  addSection("Project AGENTS.md", safeReadCap(path.join(resolvedCwd, "AGENTS.md"), 4000));

  const rulesDir = path.join(resolvedCwd, ".cloudcode", "rules");
  try {
    if (fs.existsSync(rulesDir) && fs.statSync(rulesDir).isDirectory()) {
      const files = fs.readdirSync(rulesDir).filter((f) => f.endsWith(".md")).sort();
      for (const f of files.slice(0, 12)) {
        addSection(`Rule (${f})`, safeReadCap(path.join(rulesDir, f), 2500));
      }
    }
  } catch (_) {}

  try {
    if (fs.existsSync(paths.memoryFile)) {
      const lines = fs.readFileSync(paths.memoryFile, "utf8").split(/\r?\n/).slice(0, 200).join("\n");
      addSection("Persistent Auto-Memory (MEMORY.md)", lines);
    }
  } catch (_) {}

  return sections.join("\n\n");
}

module.exports = {
  VERSION,
  WORKER_URL,
  WORKER_SECRET,
  MODELS,
  EFFORT,
  C,
  getConfigRoot,
  getProjectSlug,
  getProjectDir,
  getProjectPaths,
  ensureDir,
  loadSettings,
  saveSettings,
  loadProjectContext
};
