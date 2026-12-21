// Shrinks a PNG from Playwright (8-bit RGBA) to a 256-color palette PNG with alpha, so README images stay small.
// No dependencies: Node's zlib, median cut for the palette, light Floyd–Steinberg dithering against banding in the glows.
//   const quantize = require('./quantize.cjs'); quantize(buffer) -> buffer
const zlib = require('zlib');

const SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc32 = (buf) => { let c = -1; for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };

function decode(png) {
  let pos = 8, w, h, depth, type; const idat = [];
  while (pos < png.length) {
    const len = png.readUInt32BE(pos), name = png.toString('ascii', pos + 4, pos + 8), data = png.subarray(pos + 8, pos + 8 + len);
    if (name === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); depth = data[8]; type = data[9]; if (data[12]) throw new Error('interlaced PNG'); }
    if (name === 'IDAT') idat.push(data);
    pos += 12 + len;
  }
  if (depth !== 8 || (type !== 6 && type !== 2)) throw new Error('expects 8-bit RGB(A)');
  const bpp = type === 6 ? 4 : 3, raw = zlib.inflateSync(Buffer.concat(idat)), stride = w * bpp;
  const out = Buffer.alloc(w * h * 4); let prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? line[x - bpp] : 0, b = prev[x], c = x >= bpp ? prev[x - bpp] : 0;
      let p = 0;
      if (f === 1) p = a; else if (f === 2) p = b; else if (f === 3) p = (a + b) >> 1;
      else if (f === 4) { const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      line[x] = (line[x] + p) & 255;
    }
    for (let x = 0; x < w; x++) { const s = x * bpp, d = (y * w + x) * 4; out[d] = line[s]; out[d + 1] = line[s + 1]; out[d + 2] = line[s + 2]; out[d + 3] = bpp === 4 ? line[s + 3] : 255; }
    prev = line;
  }
  return { w, h, px: out };
}

function palette(px, size) {
  // Sample, then median cut on RGBA (alpha weighted so the rounded corners get their own steps).
  const n = px.length / 4, step = Math.max(1, Math.floor(n / 200000)), pts = [];
  for (let i = 0; i < n; i += step) pts.push([px[i * 4], px[i * 4 + 1], px[i * 4 + 2], px[i * 4 + 3]]);
  let boxes = [pts];
  while (boxes.length < size) {
    let best = -1, bi = -1, bc = 0;
    boxes.forEach((b, i) => {
      if (b.length < 2) return;
      for (let c = 0; c < 4; c++) { let lo = 255, hi = 0; for (const p of b) { if (p[c] < lo) lo = p[c]; if (p[c] > hi) hi = p[c]; } const r = (hi - lo) * Math.sqrt(b.length); if (r > best) { best = r; bi = i; bc = c; } }
    });
    if (bi < 0 || best <= 0) break;
    const b = boxes[bi].sort((p, q) => p[bc] - q[bc]), mid = b.length >> 1;
    boxes.splice(bi, 1, b.slice(0, mid), b.slice(mid));
  }
  return boxes.map((b) => { const s = [0, 0, 0, 0]; for (const p of b) for (let c = 0; c < 4; c++) s[c] += p[c]; return s.map((v) => Math.round(v / b.length)); });
}

function chunk(name, data) {
  const head = Buffer.alloc(8); head.writeUInt32BE(data.length, 0); head.write(name, 4, 'ascii');
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

module.exports = function quantize(png, { colors = 256, dither = 0.75 } = {}) {
  const { w, h, px } = decode(png), pal = palette(px, colors), cache = new Map();
  const nearest = (r, g, b, a) => {
    const key = ((r >> 2) << 18) | ((g >> 2) << 12) | ((b >> 2) << 6) | (a >> 2);
    let hit = cache.get(key); if (hit !== undefined) return hit;
    let bd = Infinity; hit = 0;
    for (let i = 0; i < pal.length; i++) { const p = pal[i], d = (p[0] - r) ** 2 * 2 + (p[1] - g) ** 2 * 3 + (p[2] - b) ** 2 + (p[3] - a) ** 2 * 4; if (d < bd) { bd = d; hit = i; } }
    cache.set(key, hit); return hit;
  };
  const err = new Float32Array(w * 4 * 2), idx = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++) {
    const cur = (y & 1) * w * 4, nxt = ((y + 1) & 1) * w * 4; err.fill(0, nxt, nxt + w * 4);
    idx[y * (w + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4, e = cur + x * 4, v = [0, 1, 2, 3].map((c) => Math.max(0, Math.min(255, Math.round(px[o + c] + err[e + c]))));
      const i = nearest(v[0], v[1], v[2], v[3]); idx[y * (w + 1) + 1 + x] = i;
      for (let c = 0; c < 4; c++) {
        const d = (v[c] - pal[i][c]) * dither;
        if (x + 1 < w) err[e + 4 + c] += d * 7 / 16;
        if (x > 0) err[nxt + (x - 1) * 4 + c] += d * 3 / 16;
        err[nxt + x * 4 + c] += d * 5 / 16;
        if (x + 1 < w) err[nxt + (x + 1) * 4 + c] += d / 16;
      }
    }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 3;
  const plte = Buffer.from(pal.flatMap((p) => p.slice(0, 3))), trns = Buffer.from(pal.map((p) => p[3]));
  return Buffer.concat([SIG, chunk('IHDR', ihdr), chunk('PLTE', plte), chunk('tRNS', trns),
    chunk('IDAT', zlib.deflateSync(idx, { level: 9, memLevel: 9 })), chunk('IEND', Buffer.alloc(0))]);
};
