'use strict';

/**
 * DshServer — hosts the official `dsh web` server as a child process.
 *
 * The child runs through Electron's bundled Node (ELECTRON_RUN_AS_NODE), so
 * end users do not need a Node.js installation. Its stdio goes straight to a
 * log file descriptor (no pipes), keeping the process tree clean and
 * diagnosable.
 */

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');

const DEFAULT_PORT = 3080;
const MAX_PORT_TRIES = 20;
const READY_TIMEOUT_MS = 120_000;
const POLL_INTERVAL_MS = 250;

function resolveDshBin(appPath) {
  const candidate = path.join(
    appPath, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'
  );
  if (!fs.existsSync(candidate)) {
    throw new Error(
      `dsh runtime not found at ${candidate}; reinstall dependencies.`
    );
  }
  return candidate;
}

function isPortFree(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.unref();
    srv.once('error', () => resolve(false));
    srv.once('listening', () => srv.close(() => resolve(true)));
    srv.listen(port, '127.0.0.1');
  });
}

async function pickPort(preferred) {
  for (let i = 0; i < MAX_PORT_TRIES; i++) {
    const port = preferred + i;
    if (await isPortFree(port)) return port;
  }
  throw new Error(
    `no free port found in ${preferred}-${preferred + MAX_PORT_TRIES - 1}`
  );
}

function probe(port) {
  return new Promise((resolve) => {
    const req = http.get(
      { host: '127.0.0.1', port, path: '/', timeout: 1500 },
      (res) => { res.resume(); resolve(true); }
    );
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.on('error', () => resolve(false));
  });
}

class DshServer extends EventEmitter {
  /**
   * @param {object} opts
   * @param {string} opts.appPath    app root (dev: project root, packaged: app dir)
   * @param {number} opts.logFd      open file descriptor for the child's stdout/stderr
   * @param {string} [opts.workspaceDir] cwd for dsh (its default workspace root)
   * @param {number} [opts.preferredPort]
   */
  constructor({ appPath, logFd, workspaceDir, preferredPort = DEFAULT_PORT }) {
    super();
    this.appPath = appPath;
    this.logFd = logFd;
    this.workspaceDir = workspaceDir || os.homedir();
    this.preferredPort = preferredPort;
    this.port = null;
    this.child = null;
    this.stopping = false;
    this.ready = false;
  }

  async start() {
    const bin = resolveDshBin(this.appPath);
    this.port = await pickPort(this.preferredPort);

    const child = spawn(
      process.execPath,
      [bin, 'web', '--port', String(this.port)],
      {
        cwd: this.workspaceDir,
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
        stdio: ['ignore', this.logFd, this.logFd],
        windowsHide: true,
        detached: process.platform !== 'win32',
      }
    );
    this.child = child;

    child.once('error', (err) => {
      // Failed to spawn at all.
      this.child = null;
      this.emit('unexpected-exit', { code: null, signal: null, reason: err.message });
    });
    child.once('exit', (code, signal) => {
      this.child = null;
      this.ready = false;
      if (!this.stopping) {
        this.emit('unexpected-exit', { code, signal, reason: null });
      }
    });

    return this;
  }

  async waitReady(timeoutMs = READY_TIMEOUT_MS) {
    const deadline = Date.now() + timeoutMs;
    // eslint-disable-next-line no-async-promise-executor
    return new Promise((resolve, reject) => {
      const onUnexpectedExit = ({ code, reason }) => {
        clearInterval(poll);
        this.removeListener('unexpected-exit', onUnexpectedExit);
        reject(new Error(
          `dsh exited while starting${reason ? `: ${reason}` : ` (code ${code})`}`
        ));
      };
      this.once('unexpected-exit', onUnexpectedExit);

      const poll = setInterval(() => {
        probe(this.port).then((ok) => {
          if (ok) {
            clearInterval(poll);
            this.removeListener('unexpected-exit', onUnexpectedExit);
            this.ready = true;
            resolve();
          } else if (Date.now() > deadline) {
            clearInterval(poll);
            this.removeListener('unexpected-exit', onUnexpectedExit);
            reject(new Error(`timed out after ${timeoutMs}ms waiting for dsh web on port ${this.port}`));
          }
        });
      }, POLL_INTERVAL_MS);
    });
  }

  /** Forcefully stop the child and, on Windows, its whole process tree. */
  stop() {
    this.stopping = true;
    const child = this.child;
    if (!child || child.exitCode !== null || child.signalCode !== null) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const done = () => { clearTimeout(fallback); resolve(); };
      child.once('exit', done);
      const fallback = setTimeout(() => done(), 3500);
      this._killTree();
    });
  }

  /** Fire-and-forget kill, used from will-quit where we cannot await. */
  stopSync() {
    this.stopping = true;
    this._killTree();
  }

  _killTree() {
    const child = this.child;
    if (!child) return;
    try {
      if (process.platform === 'win32') {
        spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
          windowsHide: true,
          stdio: 'ignore',
        });
      } else {
        try { process.kill(-child.pid, 'SIGTERM'); } catch { /* ignore */ }
      }
    } catch { /* ignore */ }
  }
}

module.exports = { DshServer, DEFAULT_PORT };
