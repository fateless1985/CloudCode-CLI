// CloudCode CLI v2.0 — Native Multi-Agent /swarm Coordinator + Concurrent Workers
"use strict";

const fs = require("fs");
const path = require("path");
const { C, EFFORT, ensureDir, getProjectPaths } = require("./config");

function extractJsonArray(text) {
  const s = String(text || "");
  const start = s.indexOf("[");
  const end = s.lastIndexOf("]");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(s.slice(start, end + 1));
    return Array.isArray(parsed) ? parsed : null;
  } catch (_) {
    return null;
  }
}

async function runWorker({ worker, idx, goal, model, eff, api, toolExec, rl, board }) {
  const name = String(worker.name || `worker-${idx + 1}`).slice(0, 24);
  const readOnly = Boolean(worker.readOnly);
  const schemas = toolExec.getSchemas(readOnly).filter((s) => s.function.name !== "spawn_subagent");

  const sys = [
    `You are swarm worker "${name}" (${worker.role || "Specialist"}) in workspace ${toolExec.permMgr.primaryDir}.`,
    `Overall Swarm Goal: ${goal}`,
    `Your Owned Slice: ${worker.task}`,
    readOnly
      ? "You are READ-ONLY. Inspect files, search code, and report exact findings with file paths and line numbers."
      : "Complete your assigned slice carefully using workspace tools, verify your changes, and return a concise summary of files touched and test results."
  ].join("\n");

  const msgs = [
    { role: "system", content: sys },
    { role: "user", content: `Execute your assigned slice now: ${worker.task}` }
  ];

  console.log(`${C.cyan}[SWARM · ${name}]${C.reset} started (${readOnly ? "read-only" : "read/write"}) -> ${C.dim}${String(worker.task).slice(0, 90)}${C.reset}`);

  let finalReport = "";
  for (let step = 0; step < 6; step++) {
    try {
      const resp = await api.postChat({
        model,
        max_tokens: eff.maxTokens,
        temperature: eff.temp,
        messages: msgs,
        tools: schemas,
        tool_choice: "auto"
      });
      if (resp.status !== 200 || !resp.json || !resp.json.choices) {
        finalReport = `Worker failed with HTTP ${resp.status}`;
        break;
      }
      const m = resp.json.choices[0].message || {};
      const tcs = Array.isArray(m.tool_calls) ? m.tool_calls : [];
      if (tcs.length > 0) {
        msgs.push({ role: "assistant", content: m.content || "", tool_calls: tcs });
        for (const tc of tcs) {
          const fn = tc.function && tc.function.name;
          const fArgs = tc.function && tc.function.arguments;
          console.log(`${C.dim}  [${name}] tool: ${fn}${C.reset}`);
          const res = await toolExec.execute(rl, fn, fArgs, { readOnly });
          msgs.push({ role: "tool", tool_call_id: tc.id, content: String(res) });
        }
        continue;
      }
      finalReport = (m.content || m.reasoning_content || m.reasoning || "").trim() || "(empty response)";
      break;
    } catch (err) {
      finalReport = `Worker error: ${err.message || err}`;
      break;
    }
  }

  if (!finalReport) finalReport = "Reached max worker steps without final summary.";
  board.push({
    name,
    role: worker.role || "Specialist",
    readOnly,
    task: worker.task,
    report: finalReport,
    finishedAt: new Date().toISOString()
  });
  console.log(`${C.green}[SWARM · ${name}]${C.reset} posted report (${finalReport.length} chars).`);
}

async function runSwarm({ goal, workerCount, model, effort, toolExec, api, rl }) {
  const count = Math.min(4, Math.max(2, Number(workerCount || 3)));
  const eff = EFFORT[effort] || EFFORT.med;
  const targetModel = model || "auto";

  console.log(`\n${C.magenta}${C.bold}[SWARM COORDINATOR]${C.reset} Planning ${count} parallel workers for: ${goal}`);

  // Step 1: Decompose goal into worker slices
  let planWorkers = null;
  try {
    const planResp = await api.postChat({
      model: targetModel,
      max_tokens: 1200,
      temperature: 0.25,
      messages: [
        {
          role: "system",
          content: `Break the user's goal in ${toolExec.permMgr.primaryDir} into ${count} non-overlapping parallel worker slices. Return ONLY a JSON array of objects: [{"name":"short-id","role":"2-4 word role","readOnly":true|false,"task":"specific self-contained instruction"}]. Keep at least one verifier/reviewer readOnly:true.`
        },
        { role: "user", content: goal }
      ]
    });
    if (planResp.status === 200 && planResp.json && planResp.json.choices) {
      const txt = planResp.json.choices[0].message.content || "";
      planWorkers = extractJsonArray(txt);
    }
  } catch (_) {}

  if (!planWorkers || !planWorkers.length) {
    planWorkers = [
      { name: "explorer", role: "Codebase Explorer", readOnly: true, task: `Inspect workspace structure and relevant files for: ${goal}` },
      { name: "builder", role: "Lead Implementer", readOnly: false, task: `Implement or answer core requirements for: ${goal}` },
      { name: "verifier", role: "Quality Reviewer", readOnly: true, task: `Verify correctness, edge cases, and tests related to: ${goal}` }
    ].slice(0, count);
  }

  // Step 2: Run workers concurrently (slight stagger to be gentle on free endpoints)
  const board = [];
  await Promise.all(
    planWorkers.slice(0, count).map((worker, idx) =>
      new Promise((resolve) => setTimeout(resolve, idx * 350))
        .then(() => runWorker({ worker, idx, goal, model: targetModel, eff, api, toolExec, rl, board }))
    )
  );

  // Persist swarm board artifact
  try {
    const paths = getProjectPaths(toolExec.permMgr.primaryDir);
    ensureDir(paths.swarmsDir);
    const swarmFile = path.join(paths.swarmsDir, `swarm_${Date.now()}.json`);
    fs.writeFileSync(swarmFile, JSON.stringify({ goal, model: targetModel, createdAt: new Date().toISOString(), board }, null, 2), "utf8");
    console.log(`${C.dim}[SWARM] Board saved -> ${swarmFile}${C.reset}`);
  } catch (_) {}

  // Step 3: Coordinator synthesis
  console.log(`${C.magenta}${C.bold}[SWARM COORDINATOR]${C.reset} Synthesizing final report...`);
  const boardText = board
    .map((b) => `### Worker: ${b.name} (${b.role})\nTask: ${b.task}\nReport:\n${b.report.slice(0, 3500)}`)
    .join("\n\n---\n\n");

  const synthResp = await api.postChat({
    model: targetModel,
    max_tokens: eff.maxTokens,
    temperature: eff.temp,
    messages: [
      {
        role: "system",
        content: "You are the Swarm Coordinator. Synthesize all worker reports into one crisp, accurate final answer grounded only in what workers observed."
      },
      { role: "user", content: `Goal: ${goal}\n\nWorker Board:\n${boardText}` }
    ]
  });

  let finalText = "";
  if (synthResp.status === 200 && synthResp.json && synthResp.json.choices) {
    finalText = (synthResp.json.choices[0].message.content || "").trim();
  }
  if (!finalText) finalText = boardText;

  console.log(`\n${C.bold}${C.magenta}[SWARM SYNTHESIS · ${synthResp.used || targetModel}]${C.reset}\n${finalText}\n`);
  return { board, summary: finalText };
}

module.exports = { runSwarm };
