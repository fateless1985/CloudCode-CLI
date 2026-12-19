// CloudCode CLI v2.0 — Live Bridge Client to CloudCode Desktop OSS (127.0.0.1:17615)
// Zero external dependencies: uses built-in http + crypto RFC 6455 WebSocket client.
"use strict";

const http = require("http");
const net = require("net");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawn } = require("child_process");

function checkDesktopHealth(port) {
  return new Promise((resolve) => {
    const req = http.get({ hostname: "127.0.0.1", port, path: "/health", timeout: 3000 }, (res) => {
      let data = "";
      res.on("data", (c) => { data += c; });
      res.on("end", () => {
        try {
          resolve({ ok: res.statusCode === 200, status: res.statusCode, json: JSON.parse(data) });
        } catch (_) {
          resolve({ ok: res.statusCode === 200, status: res.statusCode, raw: data });
        }
      });
    });
    req.on("timeout", () => { req.destroy(); resolve({ ok: false, err: "timeout" }); });
    req.on("error", (e) => resolve({ ok: false, err: e.message }));
  });
}

function encodeWsTextFrame(text) {
  const payload = Buffer.from(text, "utf8");
  const len = payload.length;
  const mask = crypto.randomBytes(4);
  let header;
  if (len < 126) {
    header = Buffer.alloc(6);
    header[0] = 0x81;
    header[1] = 0x80 | len;
    mask.copy(header, 2);
  } else if (len < 65536) {
    header = Buffer.alloc(8);
    header[0] = 0x81;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(len, 2);
    mask.copy(header, 4);
  } else {
    header = Buffer.alloc(14);
    header[0] = 0x81;
    header[1] = 0x80 | 127;
    header.writeUInt32BE(0, 2);
    header.writeUInt32BE(len, 6);
    mask.copy(header, 10);
  }
  const masked = Buffer.alloc(len);
  for (let i = 0; i < len; i++) masked[i] = payload[i] ^ mask[i & 3];
  return Buffer.concat([header, masked]);
}

class DesktopBridgeClient {
  constructor() {
    this.connected = false;
    this.port = 17615;
    this.socket = null;
    this.buf = Buffer.alloc(0);
    this.pending = new Map();
    this.reqSeq = 1;
    this.tools = [];
  }

  connect(port = 17615) {
    this.disconnect();
    this.port = port;
    return new Promise((resolve, reject) => {
      const key = crypto.randomBytes(16).toString("base64");
      const req = http.request({
        hostname: "127.0.0.1",
        port,
        path: "/ws",
        method: "GET",
        headers: {
          Connection: "Upgrade",
          Upgrade: "websocket",
          "Sec-WebSocket-Version": "13",
          "Sec-WebSocket-Key": key
        },
        timeout: 4000
      });

      req.on("upgrade", (_res, socket, head) => {
        this.socket = socket;
        this.connected = true;
        if (head && head.length) this._onData(head);
        socket.on("data", (chunk) => this._onData(chunk));
        socket.on("close", () => {
          this.connected = false;
          this.socket = null;
          for (const [, p] of this.pending) p.reject(new Error("Desktop bridge disconnected"));
          this.pending.clear();
        });
        socket.on("error", () => {});
        resolve(true);
      });

      req.on("error", (e) => reject(e));
      req.on("timeout", () => { req.destroy(); reject(new Error("WebSocket upgrade timed out")); });
      req.end();
    });
  }

  _onData(chunk) {
    this.buf = Buffer.concat([this.buf, chunk]);
    while (this.buf.length >= 2) {
      const b0 = this.buf[0];
      const b1 = this.buf[1];
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (this.buf.length < 4) return;
        len = this.buf.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (this.buf.length < 10) return;
        len = this.buf.readUInt32BE(6);
        offset = 10;
      }
      if (masked) offset += 4;
      if (this.buf.length < offset + len) return;
      const payload = this.buf.slice(offset, offset + len);
      this.buf = this.buf.slice(offset + len);

      if (opcode === 0x08) {
        this.disconnect();
        return;
      }
      if (opcode === 0x01) {
        try {
          const msg = JSON.parse(payload.toString("utf8"));
          const id = msg.id;
          if (id && this.pending.has(id)) {
            const p = this.pending.get(id);
            this.pending.delete(id);
            p.resolve(msg);
          }
        } catch (_) {}
      }
    }
  }

  request(type, payload = {}) {
    if (!this.connected || !this.socket) {
      return Promise.reject(new Error("Not connected to CloudCode Desktop. Run /connect first."));
    }
    const id = `cli_${this.reqSeq++}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`Desktop bridge timeout on ${type}`));
        }
      }, 30000);
      this.pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); }
      });
      const frame = encodeWsTextFrame(JSON.stringify(Object.assign({ id, type }, payload)));
      this.socket.write(frame);
    });
  }

  async listTools() {
    const res = await this.request("tools/list");
    let list = [];
    if (res && Array.isArray(res.tools)) list = res.tools;
    else if (res && res.result && Array.isArray(res.result.tools)) list = res.result.tools;
    else if (res && res.data && Array.isArray(res.data.tools)) list = res.data.tools;
    else if (res && res.payload && Array.isArray(res.payload.tools)) list = res.payload.tools;
    else if (res && Array.isArray(res.result)) list = res.result;
    else if (res && res.data && Array.isArray(res.data)) list = res.data;
    else if (res && Array.isArray(res.servers)) {
      for (const s of res.servers) {
        if (s && Array.isArray(s.tools)) list.push(...s.tools);
      }
    } else if (res && res.data && Array.isArray(res.data.servers)) {
      for (const s of res.data.servers) {
        if (s && Array.isArray(s.tools)) list.push(...s.tools);
      }
    }
    this.tools = list;
    return list;
  }

  async callTool(name, args) {
    const res = await this.request("tools/call", { tool: name, name, arguments: args || {} });
    if (res && res.error) return `Error: ${res.error}`;
    return typeof res.result === "string" ? res.result : JSON.stringify(res.result !== undefined ? res.result : res, null, 2);
  }

  disconnect() {
    this.connected = false;
    this.tools = [];
    if (this.socket) {
      try { this.socket.destroy(); } catch (_) {}
      this.socket = null;
    }
  }
}

class BlenderDirectClient {
  constructor() {
    this.connected = false;
    this.mode = null; // "http" (9877) or "tcp" (9876)
    this.tools = [
      {
        name: "blender_scene_info",
        description: "Inspect all objects, types, locations, and scales in the live Blender scene.",
        inputSchema: { type: "object", properties: {} }
      },
      {
        name: "blender_execute_python",
        description: "Execute a Python (bpy) script live inside Blender.",
        inputSchema: { type: "object", properties: { code: { type: "string", description: "Python bpy code to run in Blender" } }, required: ["code"] }
      }
    ];
  }

  async connect() {
    // 1. Try CloudCode Blender HTTP bridge on 127.0.0.1:9877
    const h = await checkDesktopHealth(9877);
    if (h.ok) {
      this.connected = true;
      this.mode = "http";
      return { ok: true, mode: "HTTP 127.0.0.1:9877" };
    }
    // 2. Fallback: raw TCP JSON socket on 127.0.0.1:9876
    const tcpOk = await new Promise((resolve) => {
      const s = net.createConnection({ host: "127.0.0.1", port: 9876, timeout: 2500 }, () => { s.destroy(); resolve(true); });
      s.on("error", () => resolve(false));
      s.on("timeout", () => { s.destroy(); resolve(false); });
    });
    if (tcpOk) {
      this.connected = true;
      this.mode = "tcp";
      return { ok: true, mode: "TCP 127.0.0.1:9876" };
    }
    this.connected = false;
    return { ok: false, err: "Blender bridge not detected on 127.0.0.1:9877 (HTTP) or 127.0.0.1:9876 (TCP)" };
  }

  callTool(name, args = {}) {
    if (this.mode === "http") {
      return new Promise((resolve) => {
        const body = JSON.stringify({ tool: name, args });
        const req = http.request({
          hostname: "127.0.0.1",
          port: 9877,
          path: "/execute",
          method: "POST",
          headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) },
          timeout: 30000
        }, (res) => {
          let data = "";
          res.on("data", (c) => { data += c; });
          res.on("end", () => resolve(data || "(ok)"));
        });
        req.on("error", (e) => resolve(`Error: ${e.message}`));
        req.on("timeout", () => { req.destroy(); resolve("Error: Blender HTTP timeout"); });
        req.write(body);
        req.end();
      });
    }
    // TCP JSON fallback (9876)
    return new Promise((resolve) => {
      const payload = name === "blender_scene_info"
        ? { type: "get_scene_info", params: {} }
        : { type: "execute_code", params: { code: args.code || "" } };
      const s = net.createConnection({ host: "127.0.0.1", port: 9876, timeout: 30000 }, () => {
        s.write(JSON.stringify(payload));
      });
      let out = "";
      s.on("data", (c) => { out += c.toString("utf8"); });
      s.on("end", () => resolve(out || "(ok)"));
      s.on("error", (e) => resolve(`Error: ${e.message}`));
      s.on("timeout", () => { s.destroy(); resolve("Error: Blender TCP timeout"); });
    });
  }

  disconnect() {
    this.connected = false;
    this.mode = null;
  }
}

function findStudioMcpExe(customPath) {
  if (customPath && fs.existsSync(customPath)) return customPath;
  if (process.platform === "darwin") {
    const macCandidates = [
      "/Applications/RobloxStudio.app/Contents/MacOS/StudioMCP",
      path.join(process.env.HOME || "", "Applications", "RobloxStudio.app", "Contents", "MacOS", "StudioMCP")
    ];
    return macCandidates.find((p) => fs.existsSync(p)) || null;
  }
  if (process.platform !== "win32") return null;
  const base = path.join(process.env.LOCALAPPDATA || "", "Roblox", "Versions");
  if (!fs.existsSync(base)) return null;
  const dirs = fs.readdirSync(base)
    .filter((d) => d.startsWith("version-"))
    .map((d) => {
      const exe = path.join(base, d, "StudioMCP.exe");
      return fs.existsSync(exe) ? { exe, mtime: fs.statSync(exe).mtimeMs } : null;
    })
    .filter(Boolean)
    .sort((a, b) => b.mtime - a.mtime);
  return dirs.length ? dirs[0].exe : null;
}

class RobloxStudioDirectClient {
  constructor() {
    this.connected = false;
    this.proc = null;
    this.buf = "";
    this.reqId = 1;
    this.pending = new Map();
    this.tools = [];
    this.exePath = null;
  }

  async connect(customPath) {
    this.disconnect();
    const exe = findStudioMcpExe(customPath);
    if (!exe) {
      const hint = process.platform === "darwin"
        ? "StudioMCP not found in /Applications/RobloxStudio.app/Contents/MacOS/StudioMCP"
        : "StudioMCP.exe not found in %LOCALAPPDATA%\\Roblox\\Versions";
      return { ok: false, err: hint };
    }
    this.exePath = exe;
    this.proc = spawn(exe, ["--stdio"], { stdio: ["pipe", "pipe", "pipe"] });
    this.proc.stdout.on("data", (chunk) => {
      this.buf += chunk.toString("utf8");
      let nl;
      while ((nl = this.buf.indexOf("\n")) !== -1) {
        const line = this.buf.slice(0, nl).trim();
        this.buf = this.buf.slice(nl + 1);
        if (!line) continue;
        try {
          const msg = JSON.parse(line);
          if (msg.id && this.pending.has(msg.id)) {
            const p = this.pending.get(msg.id);
            this.pending.delete(msg.id);
            p.resolve(msg);
          }
        } catch (_) {}
      }
    });
    this.proc.on("exit", () => {
      this.connected = false;
      this.proc = null;
    });

    try {
      await this._rpc("initialize", {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "CloudCode-CLI", version: "2.0.0" }
      });
      this._notify("notifications/initialized", {});
      const listRes = await this._rpc("tools/list", {});
      this.tools = (listRes && listRes.result && Array.isArray(listRes.result.tools)) ? listRes.result.tools : [];
      this.connected = true;
      return { ok: true, exe, toolCount: this.tools.length };
    } catch (e) {
      this.disconnect();
      return { ok: false, err: e.message };
    }
  }

  _notify(method, params) {
    if (!this.proc || !this.proc.stdin.writable) return;
    this.proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");
  }

  _rpc(method, params) {
    if (!this.proc || !this.proc.stdin.writable) return Promise.reject(new Error("StudioMCP not running"));
    const id = this.reqId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`StudioMCP timeout on ${method}`));
        }
      }, 25000);
      this.pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); }
      });
      this.proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });
  }

  async callTool(name, args = {}) {
    const res = await this._rpc("tools/call", { name, arguments: args });
    if (res && res.error) return `Error: ${res.error.message || JSON.stringify(res.error)}`;
    return JSON.stringify(res.result !== undefined ? res.result : res, null, 2);
  }

  disconnect() {
    this.connected = false;
    this.tools = [];
    if (this.proc) {
      try { this.proc.kill(); } catch (_) {}
      this.proc = null;
    }
  }
}

module.exports = {
  checkDesktopHealth,
  DesktopBridgeClient,
  BlenderDirectClient,
  RobloxStudioDirectClient
};
