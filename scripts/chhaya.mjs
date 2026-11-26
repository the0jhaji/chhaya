#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import net from "node:net";
import { fileURLToPath } from "node:url";
import readline from "node:readline";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const backend = path.join(root, "backend");
const frontend = path.join(root, "frontend");
const isWindows = process.platform === "win32";
const command = process.argv[2] ?? "help";

function loadEnv(file) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match || match[1] in process.env) continue;
    let value = match[2];
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    else value = value.replace(/\s+#.*$/, "");
    process.env[match[1]] = value;
  }
}

loadEnv(path.join(root, ".env"));
loadEnv(path.join(backend, ".env"));

function fail(message) { console.error(`CHHAYA: ${message}`); process.exit(1); }
function checkNode() {
  const major = Number(process.versions.node.split(".")[0]);
  if (major < 20) fail(`Node.js 20 or newer is required; found ${process.versions.node}.`);
}
function pythonCommand() {
  const requested = process.env.PYTHON;
  const candidates = requested
    ? [{ exe: requested, prefix: [] }]
    : isWindows
      ? [{ exe: "py", prefix: ["-3"] }, { exe: "python", prefix: [] }]
      : [{ exe: "python3", prefix: [] }, { exe: "python", prefix: [] }];
  return candidates;
}
function run(exe, args, cwd, env = process.env) {
  return new Promise((resolve, reject) => {
    const child = spawn(exe, args, { cwd, env, stdio: "inherit", shell: isWindows && exe === "npm" });
    child.once("error", reject);
    child.once("exit", (code) => code === 0 ? resolve() : reject(new Error(`${exe} exited with code ${code ?? "unknown"}`)));
  });
}
async function installBackend() {
  let selectedPython;
  for (const candidate of pythonCommand()) {
    const probe = spawnSync(candidate.exe, [...candidate.prefix, "--version"], { cwd: root, encoding: "utf8", windowsHide: true });
    const version = `${probe.stdout ?? ""} ${probe.stderr ?? ""}`.match(/Python\s+(\d+)\.(\d+)/);
    if (probe.status === 0 && version && (Number(version[1]) > 3 || Number(version[1]) === 3 && Number(version[2]) >= 11)) {
      selectedPython = candidate;
      break;
    }
  }
  if (!selectedPython) fail("Python 3.11 or newer was not found. Install Python and ensure 'py' (Windows) or 'python3' is on PATH.");
  const venvPython = path.join(backend, ".venv", isWindows ? "Scripts/python.exe" : "bin/python");
  if (!existsSync(venvPython)) await run(selectedPython.exe, [...selectedPython.prefix, "-m", "venv", path.join(backend, ".venv")], root);
  await run(venvPython, ["-m", "pip", "install", "-r", "requirements.txt"], backend);
}
async function installFrontend() {
  checkNode();
  if (!existsSync(path.join(frontend, "package.json"))) fail("frontend/package.json is missing.");
  try { await run("npm", ["--version"], frontend); }
  catch { fail("npm was not found. Install Node.js 20 or newer, which includes npm, and add it to PATH."); }
  await run("npm", [existsSync(path.join(frontend, "package-lock.json")) ? "ci" : "install"], frontend);
}
function port(name, fallback) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(value) || value < 1 || value > 65535) fail(`${name} must be a port from 1 to 65535.`);
  return value;
}
function prefixOutput(child, name) {
  let announceReady;
  const ready = new Promise((resolve) => { announceReady = resolve; });
  for (const stream of [child.stdout, child.stderr]) {
    const lines = readline.createInterface({ input: stream });
    lines.on("line", (line) => {
      console.log(`[${name}] ${line}`);
      if (name === "backend" && line.includes("Application startup complete.")) announceReady();
      if (name === "frontend" && /Ready in\s+[\d.]+s/.test(line)) announceReady();
    });
  }
  return ready;
}
async function assertPortFree(portNumber, name) {
  await new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(portNumber, "127.0.0.1", () => probe.close(resolve));
  }).catch(() => fail(`${name} port ${portNumber} is already in use. Stop the other service or set its port in .env.`));
}
async function stopChild(child) {
  if (!child || child.exitCode !== null || child.killed) return;
  if (isWindows && child.pid) {
    await new Promise((resolve) => {
      const killer = spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore" });
      killer.once("exit", resolve); killer.once("error", resolve);
    });
  } else {
    try { process.kill(-child.pid, "SIGTERM"); } catch { child.kill("SIGTERM"); }
  }
}
async function runApplication(which) {
  checkNode();
  const pyPath = path.join(backend, ".venv", isWindows ? "Scripts/python.exe" : "bin/python");
  if ((which === "all" || which === "backend") && !existsSync(pyPath)) fail("Backend dependencies are not installed. Run backend-install.bat (or scripts/backend-install.sh) first.");
  if ((which === "all" || which === "frontend") && !existsSync(path.join(frontend, "node_modules"))) fail("Frontend dependencies are not installed. Run frontend-install.bat (or scripts/frontend-install.sh) first.");
  if (which === "all" || which === "frontend") {
    try { await run("npm", ["--version"], frontend); }
    catch { fail("npm was not found. Install Node.js 20 or newer, which includes npm, and add it to PATH."); }
  }
  const backendPort = port("BACKEND_PORT", 8000);
  const frontendPort = port("FRONTEND_PORT", 3000);
  const serviceEnv = { ...process.env };
  serviceEnv.NEXT_PUBLIC_API_BASE_URL ||= `http://localhost:${backendPort}`;
  const targets = which === "all" ? ["backend", "frontend"] : [which];
  for (const target of targets) await assertPortFree(target === "backend" ? backendPort : frontendPort, target);
  const children = [];
  const readySignals = new Map();
  let stopping = false;
  const shutdown = async (code = 0) => {
    if (stopping) return;
    stopping = true;
    await Promise.all(children.map(stopChild));
    process.exitCode = code;
  };
  process.on("SIGINT", () => void shutdown(130));
  process.on("SIGTERM", () => void shutdown(143));
  for (const target of targets) {
    const isBackend = target === "backend";
    const exe = isBackend ? pyPath : "npm";
    const args = isBackend
      ? ["-m", "uvicorn", "app.main:app", "--reload", "--host", "127.0.0.1", "--port", String(backendPort)]
      : ["run", "dev", "--", "--hostname", "127.0.0.1", "--port", String(frontendPort)];
    const child = spawn(exe, args, { cwd: isBackend ? backend : frontend, env: serviceEnv, stdio: ["inherit", "pipe", "pipe"], shell: isWindows && exe === "npm", detached: !isWindows });
    children.push(child);
    readySignals.set(target, prefixOutput(child, target));
    child.once("error", (error) => { console.error(`CHHAYA: ${target} failed to start: ${error.message}`); void shutdown(1); });
    child.once("exit", (code) => {
      if (!stopping) {
        console.error(`CHHAYA: ${target} stopped unexpectedly (exit ${code ?? "unknown"}).`);
        void shutdown(code || 1);
      }
    });
  }
  const urls = targets.map((target) => target === "backend" ? `Backend:  http://localhost:${backendPort}` : `Frontend: http://localhost:${frontendPort}`);
  console.log(`Starting CHHAYA. ${urls.join(" · ")}`);
  const checks = targets.map((target) => ({ name: target, url: target === "backend" ? `http://127.0.0.1:${backendPort}/health` : `http://127.0.0.1:${frontendPort}` }));
  const deadline = Date.now() + 60_000;
  const ready = new Set();
  while (!stopping && ready.size < checks.length && Date.now() < deadline) {
    await Promise.all(checks.filter((item) => !ready.has(item.name)).map(async (item) => {
      try {
        const response = await fetch(item.url, { signal: AbortSignal.timeout(1200) });
        if (response.ok && await Promise.race([readySignals.get(item.name).then(() => true), new Promise((resolve) => setTimeout(() => resolve(false), 0))])) {
          ready.add(item.name); console.log(`CHHAYA: ${item.name} is ready.`);
        }
      }
      catch { /* Continue polling while service starts. */ }
    }));
    if (ready.size < checks.length) await new Promise((resolve) => setTimeout(resolve, 500));
  }
  if (!stopping && ready.size < checks.length) {
    console.error(`CHHAYA: startup timed out for ${checks.filter((item) => !ready.has(item.name)).map((item) => item.name).join(", ")}. Check the service output above and port availability.`);
    await shutdown(1);
  }
  if (!stopping) await new Promise((resolve) => process.once("beforeExit", resolve));
}

const help = "Usage: node scripts/chhaya.mjs <install|install-backend|install-frontend|run|backend|frontend>";
try {
  switch (command) {
    case "install": await installBackend(); await installFrontend(); break;
    case "install-backend": await installBackend(); break;
    case "install-frontend": await installFrontend(); break;
    case "run": await runApplication("all"); break;
    case "backend": await runApplication("backend"); break;
    case "frontend": await runApplication("frontend"); break;
    default: console.log(help);
  }
} catch (error) {
  console.error(`CHHAYA: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
