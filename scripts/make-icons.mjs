/**
 * Dependency-free icon generator for DeepSeek Harness Desktop.
 *
 * Draws a simple "deck of bars" glyph on a dark rounded tile and emits:
 *   build/icon.png  (512x512, for mac/linux + preview)
 *   build/icon.ico  (single 256x256 PNG entry, for Windows)
 *
 * The PNG/ICO encoders are written by hand (zlib + CRC32) so the repo needs
 * no image tooling. Run with: npm run icons
 */

import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = join(ROOT, 'build');

// --- palette -------------------------------------------------------------
const BG = [16, 22, 34, 255];        // tile background  #101622
const BORDER = [38, 48, 68, 255];    // tile border      #263044
const ACCENT = [77, 107, 254, 255];  // bars             #4d6bfe

// --- minimal PNG encoder --------------------------------------------------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function encodePng(size, rgba) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 6;  // color type RGBA
  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (stride + 1)] = 0; // filter: none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function encodeIco(pngBuf) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(1, 4); // count
  const entry = Buffer.alloc(16);
  entry[0] = 0; // width 256
  entry[1] = 0; // height 256
  entry.writeUInt16LE(1, 4);  // color planes
  entry.writeUInt16LE(32, 6); // bits per pixel
  entry.writeUInt32LE(pngBuf.length, 8);
  entry.writeUInt32LE(22, 12); // data offset
  return Buffer.concat([header, entry, pngBuf]);
}

// --- drawing --------------------------------------------------------------
function insideRoundedRect(x, y, size, x0, y0, x1, y1, r) {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = Math.max(x0 + r, Math.min(x, x1 - r));
  const cy = Math.max(y0 + r, Math.min(y, y1 - r));
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= r * r;
}

function render(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const s = size / 64; // design on a 64-unit grid
  const put = (x, y, [r, g, b, a]) => {
    const i = (y * size + x) * 4;
    rgba[i] = r; rgba[i + 1] = g; rgba[i + 2] = b; rgba[i + 3] = a;
  };

  const tileR = 14 * s;
  const bars = [
    { x0: 14, y0: 16, x1: 50, y1: 23, o: 1.0 },
    { x0: 14, y0: 27, x1: 50, y1: 34, o: 0.72 },
    { x0: 14, y0: 38, x1: 50, y1: 45, o: 0.45 },
  ];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // transparent outside the tile
      if (!insideRoundedRect(x, y, size, 2 * s, 2 * s, 62 * s, 62 * s, tileR)) continue;

      let color = BG;
      for (const b of bars) {
        if (insideRoundedRect(x, y, size, b.x0 * s, b.y0 * s, b.x1 * s, b.y1 * s, 2.6 * s)) {
          color = [ACCENT[0], ACCENT[1], ACCENT[2], Math.round(255 * b.o)];
          break;
        }
      }
      // subtle 1px border
      const d = 1.2 * s;
      if (!insideRoundedRect(x, y, size, (2 + d) * s, (2 + d) * s, (62 - d) * s, (62 - d) * s, tileR - d)) {
        color = BORDER;
      }
      put(x, y, color);
    }
  }
  return rgba;
}

// --- main -----------------------------------------------------------------
mkdirSync(OUT_DIR, { recursive: true });

const png512 = encodePng(512, render(512));
const png256 = encodePng(256, render(256));
writeFileSync(join(OUT_DIR, 'icon.png'), png512);
writeFileSync(join(OUT_DIR, 'icon.ico'), encodeIco(png256));

console.log(`wrote build/icon.png (${png512.length} bytes)`);
console.log(`wrote build/icon.ico (${encodeIco(png256).length} bytes)`);
