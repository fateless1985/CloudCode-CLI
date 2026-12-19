// CloudCode CLI v2.0 — Zero-Dependency HTTPS Client & Usage Stats Tracker
"use strict";

const https = require("https");
const { WORKER_URL, WORKER_SECRET } = require("./config");

class ApiClient {
  constructor(opts) {
    this.workerUrl = (opts && opts.workerUrl) || WORKER_URL;
    this.workerSecret = (opts && opts.workerSecret) || WORKER_SECRET;
    this.stats = {
      requests: 0,
      retries: 0,
      failures: 0,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      totalLatencyMs: 0,
      byModel: {}
    };
  }

  _rawPost(payload, timeoutMs) {
    return new Promise((resolve, reject) => {
      const u = new URL(this.workerUrl);
      const data = Buffer.from(JSON.stringify(payload), "utf8");
      const req = https.request({
        hostname: u.hostname,
        port: u.port || 443,
        path: u.pathname + u.search,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": data.length,
          "X-CloudCode-Secret": this.workerSecret
        },
        timeout: timeoutMs
      }, (res) => {
        const chunks = [];
        res.on("data", (d) => chunks.push(d));
        res.on("end", () => {
          const raw = Buffer.concat(chunks).toString("utf8");
          let parsed = null;
          try {
            parsed = JSON.parse(raw);
          } catch (_) {
            if (res.statusCode >= 500) {
              return resolve({ status: res.statusCode, used: payload.model, json: { error: raw.slice(0, 200) } });
            }
            return reject(new Error(`HTTP ${res.statusCode}: ${raw.slice(0, 200)}`));
          }
          resolve({
            status: res.statusCode,
            used: (res.headers && res.headers["x-cloudcode-model-used"]) || payload.model,
            json: parsed
          });
        });
      });

      req.on("timeout", () => {
        req.destroy(new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s`));
      });
      req.on("error", reject);
      req.write(data);
      req.end();
    });
  }

  _recordUsage(modelUsed, latencyMs, json) {
    this.stats.requests += 1;
    this.stats.totalLatencyMs += latencyMs;
    const mKey = String(modelUsed || "unknown");
    if (!this.stats.byModel[mKey]) {
      this.stats.byModel[mKey] = { requests: 0, tokens: 0, totalMs: 0 };
    }
    this.stats.byModel[mKey].requests += 1;
    this.stats.byModel[mKey].totalMs += latencyMs;

    const u = json && json.usage;
    if (u && typeof u === "object") {
      const pt = Number(u.prompt_tokens || 0);
      const ct = Number(u.completion_tokens || 0);
      const tt = Number(u.total_tokens || (pt + ct));
      this.stats.promptTokens += pt;
      this.stats.completionTokens += ct;
      this.stats.totalTokens += tt;
      this.stats.byModel[mKey].tokens += tt;
    }
  }

  async postChat(payload, opts) {
    const options = opts || {};
    const requestedModel = payload.model || "auto";
    const timeoutMs = options.timeoutMs || 180000;
    const { loadSettings } = require("./config");
    const autoRetry = options.allowFallback !== false && loadSettings().autoRetry !== false;

    const fallbackChain = [requestedModel];
    if (autoRetry) {
      for (const m of ["auto", "deepseek-v3", "qwen-3-coder", "glm-5.3-flash", "kimi-k3.1-pro"]) {
        if (!fallbackChain.includes(m)) fallbackChain.push(m);
      }
    }

    let lastResp = null;
    let lastErr = null;
    for (let i = 0; i < fallbackChain.length; i++) {
      const tryModel = fallbackChain[i];
      const attemptPayload = Object.assign({}, payload, { model: tryModel });
      const start = Date.now();
      try {
        const resp = await this._rawPost(attemptPayload, timeoutMs);
        const elapsed = Date.now() - start;
        if (resp.status === 200 && resp.json && Array.isArray(resp.json.choices) && resp.json.choices.length > 0) {
          this._recordUsage(resp.used || tryModel, elapsed, resp.json);
          if (i > 0) resp.fallbackFrom = requestedModel;
          return resp;
        }
        lastResp = resp;
        this.stats.retries += 1;
      } catch (err) {
        lastErr = err;
        this.stats.retries += 1;
      }
      if (i < fallbackChain.length - 1) {
        await new Promise((r) => setTimeout(r, 800));
      }
    }

    this.stats.failures += 1;
    if (lastResp) return lastResp;
    throw lastErr || new Error("All Free AI models failed");
  }

  getSummary() {
    const avgMs = this.stats.requests > 0 ? Math.round(this.stats.totalLatencyMs / this.stats.requests) : 0;
    return Object.assign({ avgLatencyMs: avgMs, estimatedCostUsd: 0 }, this.stats);
  }
}

module.exports = { ApiClient };
