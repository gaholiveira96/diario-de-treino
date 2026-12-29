// Gera os ícones PNG do Eixo sem dependências: node tools/make-icons.mjs
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';

const BG = [11, 12, 15], FG = [200, 245, 58];

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, pixel) {
  const raw = Buffer.alloc(size * (size * 3 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b] = pixel(x, y);
      const o = y * (size * 3 + 1) + 1 + x * 3;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// Desenho em coordenadas 0..1, centrado; `scale` encolhe para a zona segura do ícone maskable.
function rrect(x, y, x0, y0, x1, y1, r) {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = Math.min(Math.max(x, x0 + r), x1 - r), cy = Math.min(Math.max(y, y0 + r), y1 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}
// Eixo: um anel girando em torno de uma haste vertical.
function eixo(u, v) {
  if (rrect(u, v, 0.462, 0.13, 0.538, 0.87, 0.038)) return true;
  const r = Math.hypot(u - 0.5, v - 0.5);
  return r > 0.2 && r < 0.29 && Math.abs(u - 0.5) > 0.085;
}
function icon(size, scale, rounded) {
  const ss = 3; // supersampling para bordas suaves
  return png(size, (x, y) => {
    let hit = 0, inside = 0;
    for (let i = 0; i < ss; i++) for (let j = 0; j < ss; j++) {
      const px = (x + (i + 0.5) / ss) / size, py = (y + (j + 0.5) / ss) / size;
      if (rounded && !rrect(px, py, 0, 0, 1, 1, 0.22)) continue;
      inside++;
      const u = 0.5 + (px - 0.5) / scale, v = 0.5 + (py - 0.5) / scale;
      if (eixo(u, v)) hit++;
    }
    const n = ss * ss;
    const t = hit / n, bgA = inside / n;
    // fora do canto arredondado: branco (o lançador recorta de qualquer jeito)
    return [0, 1, 2].map(c => Math.round((FG[c] * t + BG[c] * (bgA - t)) + 255 * (1 - bgA)));
  });
}

mkdirSync(new URL('../icons/', import.meta.url), { recursive: true });
const out = name => new URL('../icons/' + name, import.meta.url);
writeFileSync(out('icon-192.png'), icon(192, 1, false));
writeFileSync(out('icon-512.png'), icon(512, 1, false));
writeFileSync(out('icon-maskable-512.png'), icon(512, 0.78, false));
writeFileSync(out('apple-touch-icon.png'), icon(180, 0.9, false));
console.log('ícones gerados');
