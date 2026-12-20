#!/usr/bin/env node
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import os from "node:os";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const endpoint = process.env.GILDLINE_AGENT_URL;
const token = process.env.GILDLINE_AGENT_TOKEN;

if (!endpoint || !token) {
  console.error("Set GILDLINE_AGENT_URL and GILDLINE_AGENT_TOKEN");
  process.exit(1);
}

async function diskPercent() {
  try {
    const { stdout } = await execFileAsync("df", ["-P", "/"]);
    const line = stdout.trim().split("\n")[1] ?? "";
    const used = Number(line.split(/\s+/)[4]?.replace("%", ""));
    return Number.isFinite(used) ? used : 0;
  } catch {
    return 0;
  }
}

async function report() {
  const total = os.totalmem();
  const free = os.freemem();
  const memory = total === 0 ? 0 : ((total - free) / total) * 100;
  const cpu = Math.min(100, (os.loadavg()[0] / Math.max(1, os.cpus().length)) * 100);
  const disk = await diskPercent();
  let logs = [];
  try {
    const text = await readFile("/var/log/syslog", "utf8");
    logs = text
      .trim()
      .split("\n")
      .slice(-3)
      .map((message) => ({ level: "info", message }));
  } catch {
    logs = [{ level: "info", message: `Agent heartbeat from ${os.hostname()}` }];
  }
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({
      cpu: Math.round(cpu * 10) / 10,
      memory: Math.round(memory * 10) / 10,
      disk: Math.round(disk * 10) / 10,
      logs,
    }),
  });
  if (!response.ok) {
    console.error(await response.text());
    process.exitCode = 1;
  }
}

await report();
setInterval(() => {
  void report();
}, 30000);
