/**
 * Smoke test: boot `dsh web` in an isolated DSH_HOME and wait for readiness.
 *
 * Usage: node scripts/smoke.mjs [electron|node] [port] [timeoutMs] [--root <dir>]
 *
 *  - node     : run dsh under the stock Node.js runtime (official baseline)
 *  - electron : run dsh under Electron as Node (ELECTRON_RUN_AS_NODE),
 *               exactly how the packaged DeepSeek Harness Desktop shell hosts it
 *  - --root   : resolve node_modules and the electron binary from <dir>
 *               instead of the repo (use dist/win-unpacked/resources/app to
 *               validate a packaged build)
 *
 * Exits 0 once the server answers on 127.0.0.1:<port>, else 1 (log tail is
 * printed). The child process tree is killed before exit.
 */

import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const rootIdx = args.indexOf('--root');
const rootOverride = rootIdx >= 0 ? args[rootIdx + 1] : null;
if (rootIdx >= 0) args.splice(rootIdx, 2);

const REPO_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = rootOverride ? path.resolve(rootOverride) : REPO_ROOT;
const mode = args[0] || 'electron';
const port = Number(args[1] || 3096);
const timeoutMs = Number(args[2] || 90_000);

const bin = path.join(ROOT, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js');

function resolveExecutable() {
  if (mode === 'node') return process.execPath;
  const dev = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
  if (fs.existsSync(dev)) return dev;
  // Packaged app: electron.exe is the renamed product binary, two levels up.
  const packaged = path.join(ROOT, '..', '..', 'DeepSeek Harness Desktop.exe');
  if (fs.existsSync(packaged)) return packaged;
  return dev;
}

const executable = resolveExecutable();

if (!fs.existsSync(bin)) { console.error('dsh bin missing:', bin); process.exit(1); }
if (!fs.existsSync(executable)) { console.error('executable missing:', executable); process.exit(1); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dshdesktop-smoke-'));
const home = path.join(tmp, 'home');
const logFile = path.join(tmp, 'dsh.log');
const logFd = fs.openSync(logFile, 'a');
console.log(`[smoke] mode=${mode} executable=${executable}`);
console.log(`[smoke] DSH_HOME=${home}`);
console.log(`[smoke] log=${logFile}`);

const env = {
  ...process.env,
  DSH_HOME: home,
  ...(mode === 'electron' ? { ELECTRON_RUN_AS_NODE: '1' } : {}),
};

const child = spawn(executable, [bin, 'web', '--port', String(port)], {
  cwd: tmp,
  env,
  stdio: ['ignore', logFd, logFd],
  windowsHide: true,
});

function probe() {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/', timeout: 2000 }, (res) => {
      res.resume();
      resolve(true);
    });
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.on('error', () => resolve(false));
  });
}

function killTree(pid) {
  try {
    if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    } else {
      process.kill(-pid, 'SIGTERM');
    }
  } catch { /* ignore */ }
}

function fail(why) {
  console.error(`[smoke] FAIL: ${why}`);
  try { console.error(fs.readFileSync(logFile, 'utf8').split('\n').slice(-40).join('\n')); } catch { /* ignore */ }
  if (child.exitCode === null) killTree(child.pid);
  process.exit(1);
}

let settled = false;

child.once('error', (err) => fail(`spawn error: ${err.message}`));
child.once('exit', (code, signal) => {
  if (settled) return; // expected: we killed it after READY
  console.error(`[smoke] child exited early (code=${code} signal=${signal})`);
  fail('child exited before readiness');
});

const deadline = Date.now() + timeoutMs;
const poll = setInterval(async () => {
  try {
    if (await probe()) {
      clearInterval(poll);
      settled = true;
      console.log(`[smoke] READY http://127.0.0.1:${port}/ after ${Math.round((Date.now() + timeoutMs - deadline) / 1000)}s`);
      killTree(child.pid);
      setTimeout(() => process.exit(0), 300);
    } else if (Date.now() > deadline) {
      clearInterval(poll);
      fail(`not ready within ${timeoutMs}ms`);
    }
  } catch { /* keep polling */ }
}, 500);
