'use strict';

const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const log = require('./log');
const { DshServer } = require('./server');

const SHELL_PAGE = path.join(__dirname, '..', 'renderer', 'shell.html');

const MAX_ATTEMPTS = 2; // automatic attempts per bring-up cycle
const RETRY_DELAY_MS = 1200;

let mainWindow = null;
let server = null;
let quitting = false;
let failure = null; // { message, logTail, logPath }

function sendStatus(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('deck:status', payload);
  }
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function resolveWorkspaceDir() {
  const fromEnv = process.env.DSH_DECK_WORKSPACE;
  if (fromEnv && fs.existsSync(fromEnv)) return fromEnv;
  return os.homedir();
}

function appIcon() {
  if (process.platform === 'win32') {
    const ico = path.join(app.getAppPath(), 'build', 'icon.ico');
    if (fs.existsSync(ico)) return ico;
  }
  const png = path.join(app.getAppPath(), 'build', 'icon.png');
  return fs.existsSync(png) ? png : undefined;
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    show: false,
    backgroundColor: '#0b0e14',
    autoHideMenuBar: true,
    icon: appIcon(),
    title: 'DeepSeek Harness Desktop',
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  win.once('ready-to-show', () => {
    if (!quitting) win.show();
  });

  // Open external links in the system browser instead of the shell window.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    let local = false;
    try {
      const u = new URL(url);
      local = u.hostname === '127.0.0.1'
        && (!server || String(u.port) === String(server.port));
    } catch { /* not a URL we manage */ }
    if (!local && !url.startsWith('file:')) {
      event.preventDefault();
      if (/^https?:/i.test(url)) shell.openExternal(url);
    }
  });

  win.on('closed', () => { mainWindow = null; });
  return win;
}

async function bringUpServer(attemptNote) {
  failure = null;
  // Make sure a previous half-dead instance cannot leak.
  if (server && server.child) server.stopSync();
  server = null;

  for (let attempt = 1; ; attempt++) {
    const s = new DshServer({
      appPath: app.getAppPath(),
      logFd: log.getFd(),
      workspaceDir: resolveWorkspaceDir(),
    });
    server = s;

    s.on('unexpected-exit', ({ code, reason }) => {
      if (quitting) return;
      const why = reason || `code ${code}`;
      log.error(`dsh exited unexpectedly (${why})`);
      showFailure(new Error(`dsh exited unexpectedly (${why})`));
    });

    try {
      await s.start();
      log.info(`starting dsh web (attempt ${attempt}${attemptNote ? `, ${attemptNote}` : ''}) on port ${s.port}`);
      sendStatus({ state: 'booting', attempt, port: s.port });
      await s.waitReady();
      log.info(`dsh web ready on http://127.0.0.1:${s.port}/`);
      return s;
    } catch (err) {
      log.error(`server attempt ${attempt} failed: ${err.message}`);
      s.stopSync();
      if (attempt >= MAX_ATTEMPTS) throw err;
      sendStatus({ state: 'retry', attempt, message: err.message });
      await sleep(RETRY_DELAY_MS);
    }
  }
}

function showFailure(err) {
  const message = err && err.message ? err.message : String(err);
  const detail = {
    message,
    logTail: log.tail(80),
    logPath: log.getLogFile() || '',
  };
  failure = detail;
  log.error('showing failure screen:', message);
  if (mainWindow && !mainWindow.isDestroyed()) {
    sendStatus({ state: 'failed', message });
    mainWindow.loadFile(SHELL_PAGE);
  }
}

async function loadSplash() {
  try {
    // Fully load the splash page before we ever call loadURL, otherwise a
    // fast dsh boot can abort the in-flight splash navigation (ERR_ABORTED)
    // and wrongly send the window to the failure screen.
    await mainWindow.loadFile(SHELL_PAGE);
  } catch (err) {
    log.error('splash load failed:', err && err.message ? err.message : err);
  }
}

async function run() {
  try {
    const s = await bringUpServer('cold start');
    log.info(`loading app from http://127.0.0.1:${s.port}/`);
    await mainWindow.loadURL(`http://127.0.0.1:${s.port}/`);
  } catch (err) {
    showFailure(err);
  }
}

function registerIpc() {
  ipcMain.handle('deck:get-failure', () => failure);
  ipcMain.handle('deck:retry', async () => {
    if (!mainWindow || mainWindow.isDestroyed()) return false;
    await mainWindow.loadFile(SHELL_PAGE);
    sendStatus({ state: 'booting', attempt: 1 });
    try {
      const s = await bringUpServer('manual retry');
      await mainWindow.loadURL(`http://127.0.0.1:${s.port}/`);
      return true;
    } catch (err) {
      showFailure(err);
      return false;
    }
  });
  ipcMain.handle('deck:open-logs', () => {
    const f = log.getLogFile();
    if (f && fs.existsSync(f)) shell.showItemInFolder(f);
  });
  ipcMain.handle('deck:quit', () => app.quit());

  // Workspace directory picker for the Harness UI. The official native
  // (Koffi worker) backend can crash inside a packaged Electron-as-Node host
  // on Windows, so the Harness client calls this main-process system dialog
  // through the preload bridge instead.
  ipcMain.handle('directory-picker:open', async (event) => {
    if (!mainWindow || mainWindow.isDestroyed()
      || event.sender !== mainWindow.webContents
      || event.senderFrame !== mainWindow.webContents.mainFrame) {
      throw new Error('Directory picker requests are only allowed from the main window');
    }
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '选择工作区目录',
      properties: ['openDirectory'],
    });
    return result.canceled ? null : (result.filePaths[0] ?? null);
  });
}

async function bootstrap() {
  log.init(path.join(app.getPath('userData'), 'logs'));
  log.info(`DeepSeek Harness Desktop ${app.getVersion()} starting (electron ${process.versions.electron}, node ${process.versions.node})`);

  registerIpc();
  mainWindow = createWindow();
  await loadSplash();
  sendStatus({ state: 'starting' });
  run();
}

// --- lifecycle -----------------------------------------------------------

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(bootstrap).catch((err) => {
    log.error('fatal bootstrap error:', err && err.message ? err.message : err);
    app.quit();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('activate', async () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createWindow();
      if (server && server.ready) {
        mainWindow.loadURL(`http://127.0.0.1:${server.port}/`);
      } else {
        await loadSplash();
        sendStatus({ state: 'starting' });
        run();
      }
    }
  });

  app.on('before-quit', () => {
    quitting = true;
    if (server) server.stopSync();
  });
}
