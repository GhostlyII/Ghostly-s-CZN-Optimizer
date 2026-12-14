// Generates build/icon.png (256 px) and build/icon.ico (16-256 px) without any image library:
// a rounded dark tile with a ring of six segments (the six Memory Fragment slots).
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'build');
mkdirSync(outDir, { recursive: true });

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const ACCENT = hex('#e8456f');
const VIOLET = hex('#7c74ff');

function render(size) {
  const ss = 4; // supersampling per axis
  const px = new Float64Array(size * size * 4);
  const c = size / 2;
  const corner = size * 0.22;
  const r1 = size * 0.2;
  const r2 = size * 0.4;
  const rc = size * 0.095;
  const gap = 0.09; // radians between segments
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let R = 0;
      let G = 0;
      let B = 0;
      let A = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const fx = x + (sx + 0.5) / ss;
          const fy = y + (sy + 0.5) / ss;
          // rounded-rect tile
          const qx = Math.max(Math.abs(fx - c) - (c - corner), 0);
          const qy = Math.max(Math.abs(fy - c) - (c - corner), 0);
          if (Math.hypot(qx, qy) > corner) continue;
          const t = fy / size;
          let col = [27 + (11 - 27) * t, 32 + (13 - 32) * t, 48 + (18 - 48) * t];
          const dx = fx - c;
          const dy = fy - c;
          const r = Math.hypot(dx, dy);
          if (r >= r1 && r <= r2) {
            let a = Math.atan2(dy, dx) + Math.PI / 2; // 0 at the top
            if (a < 0) a += Math.PI * 2;
            const seg = Math.floor(a / (Math.PI / 3));
            const within = a - seg * (Math.PI / 3);
            if (within > gap / 2 && within < Math.PI / 3 - gap / 2) {
              const base = seg % 2 === 0 ? ACCENT : VIOLET;
              const shade = 0.78 + 0.22 * ((seg + 1) / 6);
              col = base.map((v) => v * shade);
            }
          }
          if (r <= rc) col = [236, 238, 244];
          R += col[0];
          G += col[1];
          B += col[2];
          A += 1;
        }
      }
      const n = ss * ss;
      const i = (y * size + x) * 4;
      if (A > 0) {
        px[i] = R / A;
        px[i + 1] = G / A;
        px[i + 2] = B / A;
      }
      px[i + 3] = (A / n) * 255;
    }
  }
  return px;
}

const crcTable = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size) {
  const px = render(size);
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size * 4; x++) raw[y * (size * 4 + 1) + 1 + x] = Math.round(Math.max(0, Math.min(255, px[y * size * 4 + x])));
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const sizes = [16, 24, 32, 48, 64, 128, 256];
const images = sizes.map((s) => ({ size: s, data: png(s) }));
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(images.length, 4);
let offset = 6 + 16 * images.length;
const entries = images.map(({ size, data }) => {
  const e = Buffer.alloc(16);
  e[0] = size >= 256 ? 0 : size;
  e[1] = size >= 256 ? 0 : size;
  e.writeUInt16LE(1, 4); // planes
  e.writeUInt16LE(32, 6); // bpp
  e.writeUInt32LE(data.length, 8);
  e.writeUInt32LE(offset, 12);
  offset += data.length;
  return e;
});
writeFileSync(path.join(outDir, 'icon.ico'), Buffer.concat([header, ...entries, ...images.map((i) => i.data)]));
writeFileSync(path.join(outDir, 'icon.png'), images.at(-1).data);
console.log(`Wrote build/icon.ico (${sizes.join(', ')} px) and build/icon.png`);
