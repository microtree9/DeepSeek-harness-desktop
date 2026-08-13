/** Load-test the dsh native dependencies under whichever Node runtime runs this file. */
'use strict';
console.log(`runtime: ${process.execPath}`);
console.log(`node: ${process.version} | abi: ${process.versions.modules} | electron: ${process.versions.electron || 'n/a'}`);
const checks = [];
try {
  const k = require('koffi');
  checks.push(`koffi OK (${k.version})`);
} catch (e) { checks.push(`koffi FAIL: ${e.message}`); }
try {
  const p = require('node-pty');
  checks.push(`node-pty OK (exports: ${Object.keys(p).join(',')})`);
} catch (e) { checks.push(`node-pty FAIL: ${e.message}`); }
console.log(checks.join('\n'));
process.exit(checks.some((c) => c.includes('FAIL')) ? 1 : 0);
