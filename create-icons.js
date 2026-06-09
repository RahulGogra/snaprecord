/**
 * SnapRecord icon generator
 * Uses only Node.js built-ins (no npm packages required).
 *
 * Usage:  node create-icons.js
 *
 * Generates icons/icon16.png, icon32.png, icon48.png, icon128.png
 */

'use strict';

const fs   = require('fs');
const path = require('path');
const zlib = require('zlib');

// ─── CRC32 (PNG requires it for each chunk) ───────────────────────────────────

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

// ─── PNG chunk builder ────────────────────────────────────────────────────────

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf  = Buffer.allocUnsafe(4);  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf  = Buffer.allocUnsafe(4);  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

// ─── Core PNG encoder (8-bit RGBA, filter=None) ───────────────────────────────

function makePNG(size, pixelFn) {
  // Signature
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  // IHDR: width, height, bit-depth=8, color-type=6(RGBA), compress=0, filter=0, interlace=0
  const ihdr = Buffer.allocUnsafe(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;

  // Raw image data: filter byte (0=None) + RGBA per pixel
  const raw = Buffer.allocUnsafe(size * (1 + size * 4));
  let i = 0;
  for (let y = 0; y < size; y++) {
    raw[i++] = 0; // filter: None
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixelFn(x, y, size);
      raw[i++] = r; raw[i++] = g; raw[i++] = b; raw[i++] = a;
    }
  }

  const idat = zlib.deflateSync(raw, { level: 9 });

  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ─── SnapRecord icon pixel function ──────────────────────────────────────────
// Indigo circle with a white "record" dot (nested circles)

function iconPixel(x, y, size) {
  const half = (size - 1) / 2;
  const dx = x - half, dy = y - half;
  const dist = Math.sqrt(dx * dx + dy * dy);
  const outerR = half;

  // Transparent outside the circle
  if (dist > outerR + 0.5) return [0, 0, 0, 0];

  // Anti-aliasing at edge
  const alpha = Math.round(255 * Math.min(1, outerR + 0.5 - dist));

  // Inner white ring
  const innerR1 = outerR * 0.58; // outer white ring
  const innerR2 = outerR * 0.35; // inner indigo dot

  if (dist <= innerR2) {
    // Center indigo dot
    return [79, 70, 229, alpha]; // indigo-600
  }

  if (dist <= innerR1) {
    // White ring
    return [255, 255, 255, alpha];
  }

  // Outer indigo circle — slight gradient for depth
  const t = (dist - innerR1) / (outerR - innerR1);
  const r = Math.round(99  - 10 * t);  // 99→89
  const g = Math.round(102 - 12 * t);  // 102→90
  const b = Math.round(241 - 30 * t);  // 241→211
  return [r, g, b, alpha];
}

// ─── Generate & save ─────────────────────────────────────────────────────────

const iconsDir = path.join(__dirname, 'icons');
if (!fs.existsSync(iconsDir)) fs.mkdirSync(iconsDir, { recursive: true });

const sizes = [16, 32, 48, 128];
for (const s of sizes) {
  const buf  = makePNG(s, iconPixel);
  const file = path.join(iconsDir, `icon${s}.png`);
  fs.writeFileSync(file, buf);
  console.log(`  ✓  icons/icon${s}.png  (${buf.length} bytes)`);
}

console.log('\nDone! Icons are ready. You can now load the extension in Chrome/Edge:');
console.log('  1. Open chrome://extensions  (or edge://extensions)');
console.log('  2. Enable "Developer mode"');
console.log('  3. Click "Load unpacked" and select this folder');
