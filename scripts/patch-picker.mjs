/**
 * Patch the bundled DSH directory-picker client so it delegates to the
 * Electron main-process dialog via the `window.dshDesktopDirectoryPicker`
 * bridge, instead of the crash-prone native (Koffi worker) picker that can
 * fail inside a packaged Electron-as-Node host on Windows.
 *
 * Idempotent: safe to run after `npm install` and before every package.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const target = join(
  ROOT,
  'node_modules',
  '@deepseek-ai',
  'dsh-client-ui-directory-picker-native',
  'lib',
  'client.js',
);

const OLD = 'const injected = () => ({ pick: () => ctx.workspaces.pickDirectory() });';
const NEW = 'const injected = () => ({ pick: () => { const bridge = window.dshDesktopDirectoryPicker; if (!bridge || typeof bridge.pick !== "function") return Promise.reject(new Error("directory picker bridge is unavailable")); return bridge.pick(); } });';

if (!existsSync(target)) {
  console.error('directory picker client not found:', target);
  process.exit(1);
}

const src = readFileSync(target, 'utf8');
if (src.includes(NEW)) {
  console.log('already patched:', target);
  process.exit(0);
}
if (!src.includes(OLD)) {
  console.error('patch target pattern not found in:', target);
  process.exit(1);
}
writeFileSync(target, src.replace(OLD, NEW));
console.log('patched:', target);
