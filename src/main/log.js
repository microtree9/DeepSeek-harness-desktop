'use strict';

const fs = require('node:fs');
const path = require('node:path');

let logFile = null;
let logFd = null;

function init(dir) {
  fs.mkdirSync(dir, { recursive: true });
  logFile = path.join(dir, 'deepseek-harness-desktop.log');
  logFd = fs.openSync(logFile, 'a');
}

function write(level, ...args) {
  const line = `[${new Date().toISOString()}] [${level}] ${args.map(String).join(' ')}\n`;
  try { process.stdout.write(line); } catch { /* ignore */ }
  if (logFd) {
    try { fs.writeSync(logFd, line); } catch { /* ignore */ }
  }
}

function info(...args) { write('INFO', ...args); }
function warn(...args) { write('WARN', ...args); }
function error(...args) { write('ERROR', ...args); }

function getFd() { return logFd; }

function getLogFile() { return logFile; }

/** Last N lines of the log file, for the failure screen. */
function tail(maxLines = 60) {
  try {
    if (!logFile) return '';
    const text = fs.readFileSync(logFile, 'utf8');
    return text.split('\n').filter(Boolean).slice(-maxLines).join('\n');
  } catch {
    return '';
  }
}

module.exports = { init, info, warn, error, getFd, getLogFile, tail };
