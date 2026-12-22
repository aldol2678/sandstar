'use strict';
// SANDSTAR mining mesh core (research/continuous-mesh).
// A density field over the mine: S x S cells per tile, one byte per vertex (0 air .. 255 rock,
// iso-surface at 128). The base field is derived from the tile world (so old tile saves load as
// they are), and digging stores per-vertex overrides on top of it. No DOM, no game globals:
// the same file runs in the game (wrapped by patch.py) and under `node --test`.

const ISO = 128;
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function b64encode(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], b = i + 1 < bytes.length ? bytes[i + 1] : 0, c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += B64[a >> 2] + B64[((a & 3) << 4) | (b >> 4)];
    out += i + 1 < bytes.length ? B64[((b & 15) << 2) | (c >> 6)] : '=';
    out += i + 2 < bytes.length ? B64[c & 63] : '=';
  }
  return out;
}
function b64decode(text) {
  const clean = String(text).replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor(clean.length * 3 / 4));
  let n = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const a = B64.indexOf(clean[i]), b = B64.indexOf(clean[i + 1] || 'A');
    const c = i + 2 < clean.length ? B64.indexOf(clean[i + 2]) : -1, d = i + 3 < clean.length ? B64.indexOf(clean[i + 3]) : -1;
    out[n++] = (a << 2) | (b >> 4);
    if (c >= 0) out[n++] = ((b & 15) << 4) | (c >> 2);
    if (d >= 0) out[n++] = ((c & 3) << 6) | d;
  }
  return out.subarray(0, n);
}

// host: { code(x,y) -> 0 air | 1 carvable rock | 2 fixed square solid, amp(x,y) -> 0..1 surface wobble weight }
function create(opt) {
  const W = opt.W, H = opt.H, S = opt.S || 4, CH = opt.CH || 8, host = opt.host;
  const seed = opt.seed | 0, NA = opt.noise === undefined ? 0.26 : opt.noise;
  const VW = W * S + 1, VH = H * S + 1, CV = CH * S;
  const CX = Math.ceil(W / CH), CY = Math.ceil(H / CH);
  const D = new Uint8Array(VW * VH);   // density in use
  const B = new Uint8Array(VW * VH);   // base density (tile world + wobble)
  const OF = new Uint8Array(VW * VH);  // 1 = D is a dug override
  const built = new Uint8Array(CX * CY);
  const dirty = new Set();             // chunk indices whose picture is stale
  const volume = new Map();            // tile index -> rock removed since the last takeVolume(), in Q units
  let overrides = 0;

  function hash3(x, y, k) {
    let n = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(k, 83492791) ^ seed) | 0;
    n = Math.imul(n ^ (n >>> 16), 0x7feb352d); n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }
  // smooth value noise in [-1, 1]
  function vnoise(x, y, k) {
    const xi = Math.floor(x), yi = Math.floor(y);
    let fx = x - xi, fy = y - yi; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const a = hash3(xi, yi, k), b = hash3(xi + 1, yi, k), c = hash3(xi, yi + 1, k), d = hash3(xi + 1, yi + 1, k);
    return ((a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy) * 2 - 1;
  }
  function wobble(px, py) { return vnoise(px * 0.55, py * 0.55, 911) * 0.7 + vnoise(px * 1.31 + 17, py * 1.31 + 9, 947) * 0.3; }

  function buildChunk(ci, cj) {
    const x0 = ci * CH, y0 = cj * CH, n = CH + 2;
    const ind = new Float32Array(n * n), amp = new Float32Array(n * n);
    for (let ty = 0; ty < n; ty++) for (let tx = 0; tx < n; tx++) {
      const x = x0 + tx - 1, y = y0 + ty - 1;
      ind[ty * n + tx] = host.code(x, y) ? 1 : 0;
      amp[ty * n + tx] = host.amp(x, y);
    }
    const i1 = ci === CX - 1 ? VW - 1 : (ci + 1) * CV - 1, j1 = cj === CY - 1 ? VH - 1 : (cj + 1) * CV - 1;
    for (let j = cj * CV; j <= j1; j++) for (let i = ci * CV; i <= i1; i++) {
      const px = i / S, py = j / S, u = px - 0.5, v = py - 0.5;
      const xa = Math.floor(u), ya = Math.floor(v), fx = u - xa, fy = v - ya;
      const a = (ya - y0 + 1) * n + (xa - x0 + 1);
      const m = (ind[a] * (1 - fx) + ind[a + 1] * fx) * (1 - fy) + (ind[a + n] * (1 - fx) + ind[a + n + 1] * fx) * fy;
      const w = (amp[a] * (1 - fx) + amp[a + 1] * fx) * (1 - fy) + (amp[a + n] * (1 - fx) + amp[a + n + 1] * fx) * fy;
      let val = m;
      if (w > 0 && m > 0 && m < 1) val = m + wobble(px, py) * NA * w * 4 * m * (1 - m);
      const byte = val <= 0 ? 0 : val >= 1 ? 255 : Math.round(val * 255);
      const idx = j * VW + i;
      B[idx] = byte;
      if (!OF[idx]) D[idx] = byte;
    }
    built[cj * CX + ci] = 1;
  }
  function ensureVertex(i, j) {
    const ci = Math.min(CX - 1, (i / CV) | 0), cj = Math.min(CY - 1, (j / CV) | 0);
    if (!built[cj * CX + ci]) buildChunk(ci, cj);
  }
  function ensureRange(i0, j0, i1, j1) {
    const c0 = Math.max(0, Math.min(CX - 1, Math.floor(i0 / CV))), c1 = Math.max(0, Math.min(CX - 1, Math.floor(i1 / CV)));
    const r0 = Math.max(0, Math.min(CY - 1, Math.floor(j0 / CV))), r1 = Math.max(0, Math.min(CY - 1, Math.floor(j1 / CV)));
    for (let cj = r0; cj <= r1; cj++) for (let ci = c0; ci <= c1; ci++) if (!built[cj * CX + ci]) buildChunk(ci, cj);
  }
  function dens(i, j) {
    if (j < 0) return 0;
    if (i < 0 || i >= VW || j >= VH) return 255;
    ensureVertex(i, j);
    return D[j * VW + i];
  }
  // bilinear density at a tile-unit point, 0..255
  function sample(x, y) {
    const gx = x * S, gy = y * S, i = Math.floor(gx), j = Math.floor(gy), fx = gx - i, fy = gy - j;
    const a = dens(i, j), b = dens(i + 1, j), c = dens(i, j + 1), d = dens(i + 1, j + 1);
    return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
  }
  function solidAt(x, y) { return sample(x, y) >= ISO; }
  // how much rock has been knocked off at a point, 0..255 (base - current)
  function damage(x, y) {
    const i = Math.round(x * S), j = Math.round(y * S);
    if (i < 0 || j < 0 || i >= VW || j >= VH) return 0;
    ensureVertex(i, j);
    return Math.max(0, B[j * VW + i] - D[j * VW + i]);
  }
  function markDirty(i, j) {
    const c0 = Math.max(0, Math.floor((i - 2) / CV)), c1 = Math.min(CX - 1, Math.floor((i + 2) / CV));
    const r0 = Math.max(0, Math.floor((j - 2) / CV)), r1 = Math.min(CY - 1, Math.floor((j + 2) / CV));
    for (let cj = r0; cj <= r1; cj++) for (let ci = c0; ci <= c1; ci++) dirty.add(cj * CX + ci);
  }
  // Volume unit: a vertex that stops being rock is worth 4 Q, shared by the tiles that touch it
  // (4 inside a tile, 2 + 2 on an edge, 1 each on a corner), so a whole tile is UNIT = 64 Q.
  function addVolume(idx) {
    const i = idx % VW, j = (idx - i) / VW;
    const txa = i % S === 0 ? i / S - 1 : Math.floor(i / S), txb = Math.floor(i / S);
    const tya = j % S === 0 ? j / S - 1 : Math.floor(j / S), tyb = Math.floor(j / S);
    const share = 4 / ((txb - txa + 1) * (tyb - tya + 1));
    for (let ty = tya; ty <= tyb; ty++) for (let tx = txa; tx <= txb; tx++) {
      if (tx < 0 || ty < 0 || tx >= W || ty >= H) continue;
      const k = ty * W + tx; volume.set(k, (volume.get(k) || 0) + share);
    }
  }
  function setOverride(idx, value) {
    if (!OF[idx]) { OF[idx] = 1; overrides++; }
    if (D[idx] >= ISO && value < ISO) addVolume(idx);
    D[idx] = value;
  }
  // area share of a tile that is still rock (trapezoid weights over its (S+1)^2 vertices)
  function tileFrac(tx, ty) {
    if (tx < 0 || ty < 0 || tx >= W || ty >= H) return ty < 0 ? 0 : 1;
    ensureRange(tx * S, ty * S, tx * S + S, ty * S + S);
    let sum = 0, total = 0;
    for (let b = 0; b <= S; b++) for (let a = 0; a <= S; a++) {
      const w = (a === 0 || a === S ? 0.5 : 1) * (b === 0 || b === S ? 0.5 : 1);
      total += w;
      if (D[(ty * S + b) * VW + tx * S + a] >= ISO) sum += w;
    }
    return sum / total;
  }
  function segDist(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
    let t = len2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
  }
  // Remove rock along the capsule a->b. amount is "seconds of work"; factorOf(tx,ty) is the
  // tile's damage per second: 0 = not carved by its own rate (a neighbour's rate still cuts the
  // shared edge), below 0 = kept whole: no vertex of that tile is touched, edges included, and
  // the open side of its surface (air vertices one step outside it) stays where it is.
  // With force, the capsule is cut to the profile outright (used when a whole tile is removed
  // by tile-based rules).
  function carve(q) {
    const ax = q.ax, ay = q.ay, bx = q.bx === undefined ? ax : q.bx, by = q.by === undefined ? ay : q.by;
    const R = q.R, inner = (q.inner === undefined ? 0.45 : q.inner) * R, amount = q.amount || 0, force = !!q.force;
    const i0 = Math.max(0, Math.ceil((Math.min(ax, bx) - R) * S)), i1 = Math.min(VW - 1, Math.floor((Math.max(ax, bx) + R) * S));
    const j0 = Math.max(0, Math.ceil((Math.min(ay, by) - R) * S)), j1 = Math.min(VH - 1, Math.floor((Math.max(ay, by) + R) * S));
    const result = { changed: 0, removed: 0, tiles: [] };
    if (i1 < i0 || j1 < j0) return result;
    ensureRange(i0, j0, i1, j1);
    const factors = new Map(), seen = new Set();
    const factor = (tx, ty) => {
      if (tx < 0 || ty < 0 || tx >= W || ty >= H) return 0;
      const k = ty * W + tx; let f = factors.get(k);
      if (f === undefined) { f = q.factorOf ? q.factorOf(tx, ty) : 1; factors.set(k, f); }
      return f;
    };
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const px = i / S, py = j / S, r = segDist(px, py, ax, ay, bx, by);
      if (r >= R) continue;
      const idx = j * VW + i, cur = D[idx];
      if (cur === 0) continue;
      let k = (r - inner) / (R - inner); k = k < 0 ? 0 : k; const fall = 1 - k * k * (3 - 2 * k);
      // a vertex on a tile border belongs to every tile that touches it
      const txa = i % S === 0 ? i / S - 1 : Math.floor(i / S), txb = Math.floor(i / S);
      const tya = j % S === 0 ? j / S - 1 : Math.floor(j / S), tyb = Math.floor(j / S);
      let f = 0, kept = false;
      for (let ty = tya; ty <= tyb; ty++) for (let tx = txa; tx <= txb; tx++) {
        const v = factor(tx, ty); if (v < 0) kept = true; else if (v > 0 && (f === 0 || v < f)) f = v;
      }
      if (kept || f <= 0) continue;
      if (cur < ISO) {
        const rxa = Math.floor((i - 2) / S), rxb = Math.floor((i + 1) / S), rya = Math.floor((j - 2) / S), ryb = Math.floor((j + 1) / S);
        for (let ty = rya; ty <= ryb && !kept; ty++) for (let tx = rxa; tx <= rxb; tx++) if (factor(tx, ty) < 0) { kept = true; break; }
        if (kept) continue;
      }
      let next;
      if (force) next = Math.min(cur, Math.round(255 * (1 - fall)));
      else next = Math.max(0, Math.round(cur - amount * f * fall * 255));
      if (next >= cur) continue;
      setOverride(idx, next); markDirty(i, j);
      result.changed++; result.removed += cur - next;
      for (let ty = tya; ty <= tyb; ty++) for (let tx = txa; tx <= txb; tx++) {
        if (tx < 0 || ty < 0 || tx >= W || ty >= H) continue;
        const key = ty * W + tx; if (!seen.has(key)) { seen.add(key); result.tiles.push(tx, ty); }
      }
    }
    return result;
  }
  // The tile at (tx,ty) is about to change in the tile world: pin the current surface so the
  // rock that is left does not move when the base field is recomputed.
  function beforeTileChange(tx, ty) {
    const i0 = Math.max(0, (tx - 1) * S), i1 = Math.min(VW - 1, (tx + 2) * S), j0 = Math.max(0, (ty - 1) * S), j1 = Math.min(VH - 1, (ty + 2) * S);
    ensureRange(i0, j0, i1, j1);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const idx = j * VW + i; if (!OF[idx]) { OF[idx] = 1; overrides++; } }
  }
  function afterTileChange(tx, ty, filled) {
    const i0 = Math.max(0, (tx - 1) * S), i1 = Math.min(VW - 1, (tx + 2) * S), j0 = Math.max(0, (ty - 1) * S), j1 = Math.min(VH - 1, (ty + 2) * S);
    const c0 = Math.floor(i0 / CV), c1 = Math.min(CX - 1, Math.floor(i1 / CV)), r0 = Math.floor(j0 / CV), r1 = Math.min(CY - 1, Math.floor(j1 / CV));
    for (let cj = r0; cj <= r1; cj++) for (let ci = c0; ci <= c1; ci++) buildChunk(ci, cj);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const idx = j * VW + i; if (!OF[idx]) continue;
      const inside = filled && i >= tx * S && i <= tx * S + S && j >= ty * S && j <= ty * S + S;
      // dropping a pin must not turn rock into air or back: volume only changes by digging
      if (inside || (Math.abs(D[idx] - B[idx]) <= 2 && (D[idx] >= ISO) === (B[idx] >= ISO))) { OF[idx] = 0; overrides--; D[idx] = B[idx]; }
      markDirty(i, j);
    }
  }
  // Drop tiny rock islands (<= maxVerts vertices) that float inside the window after a dig.
  function cleanupSlivers(x0, y0, x1, y1, maxVerts, keep) {
    const i0 = Math.max(0, Math.floor(x0 * S)), i1 = Math.min(VW - 1, Math.ceil(x1 * S)), j0 = Math.max(0, Math.floor(y0 * S)), j1 = Math.min(VH - 1, Math.ceil(y1 * S));
    if (i1 <= i0 || j1 <= j0) return 0;
    ensureRange(i0, j0, i1, j1);
    const w = i1 - i0 + 1, h = j1 - j0 + 1, mark = new Uint8Array(w * h);
    let cleaned = 0;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      if (mark[j * w + i] || D[(j + j0) * VW + i + i0] < ISO) continue;
      const stack = [i, j], cells = []; let open = false; mark[j * w + i] = 1;
      while (stack.length) {
        const y = stack.pop(), x = stack.pop(); cells.push(x, y);
        if (x === 0 || y === 0 || x === w - 1 || y === h - 1) open = true;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h || mark[ny * w + nx]) continue;
          if (D[(ny + j0) * VW + nx + i0] < ISO) continue;
          mark[ny * w + nx] = 1; stack.push(nx, ny);
        }
      }
      if (open || cells.length / 2 > maxVerts) continue;
      let guarded = false;
      for (let k = 0; k < cells.length && !guarded; k += 2) if (keep && keep((cells[k] + i0) / S, (cells[k + 1] + j0) / S)) guarded = true;
      if (guarded) continue;
      for (let k = 0; k < cells.length; k += 2) { const vi = cells[k] + i0, vj = cells[k + 1] + j0; setOverride(vj * VW + vi, 0); markDirty(vi, vj); }
      cleaned++;
    }
    return cleaned;
  }
  // Density and damage (base - current) per texel for one chunk picture, res texels per tile,
  // with a border of `margin` texels. Texel centres sit between vertices (res / S texels a cell).
  function raster(ci, cj, res, margin, outD, outDmg) {
    const size = CH * res + margin * 2, k = S / res;
    const gx0 = ci * CV - margin * k, gy0 = cj * CV - margin * k;
    ensureRange(Math.floor(gx0) - 1, Math.floor(gy0) - 1, Math.ceil(gx0 + size * k) + 1, Math.ceil(gy0 + size * k) + 1);
    for (let ty = 0; ty < size; ty++) {
      const gy = gy0 + (ty + 0.5) * k, j = Math.floor(gy), fy = gy - j;
      const ja = j < 0 ? -1 : Math.min(VH - 1, j), jb = j + 1 < 0 ? -1 : Math.min(VH - 1, j + 1);
      for (let tx = 0; tx < size; tx++) {
        const gx = gx0 + (tx + 0.5) * k, i = Math.floor(gx), fx = gx - i;
        const ia = Math.max(0, Math.min(VW - 1, i)), ib = Math.max(0, Math.min(VW - 1, i + 1));
        const a = ja < 0 ? 0 : D[ja * VW + ia], b = ja < 0 ? 0 : D[ja * VW + ib], c = jb < 0 ? 0 : D[jb * VW + ia], d = jb < 0 ? 0 : D[jb * VW + ib];
        const o = ty * size + tx;
        outD[o] = (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
        if (outDmg) {
          const ba = ja < 0 ? 0 : B[ja * VW + ia], bb = ja < 0 ? 0 : B[ja * VW + ib], bc = jb < 0 ? 0 : B[jb * VW + ia], bd = jb < 0 ? 0 : B[jb * VW + ib];
          const base = (ba + (bb - ba) * fx) * (1 - fy) + (bc + (bd - bc) * fx) * fy;
          outDmg[o] = Math.max(0, base - outD[o]);
        }
      }
    }
    return size;
  }
  // Marching-squares iso-lines of one chunk in tile units: [x0,y0,x1,y1, ...]
  function contours(ci, cj) {
    const out = [], i0 = ci * CV, j0 = cj * CV, i1 = Math.min(VW - 1, i0 + CV), j1 = Math.min(VH - 1, j0 + CV);
    ensureRange(i0, j0, i1, j1);
    const cut = (a, b) => (ISO - a) / (b - a);
    for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
      const a = D[j * VW + i], b = D[j * VW + i + 1], c = D[(j + 1) * VW + i + 1], d = D[(j + 1) * VW + i];
      const m = (a >= ISO ? 1 : 0) | (b >= ISO ? 2 : 0) | (c >= ISO ? 4 : 0) | (d >= ISO ? 8 : 0);
      if (m === 0 || m === 15) continue;
      const top = () => [(i + cut(a, b)) / S, j / S], right = () => [(i + 1) / S, (j + cut(b, c)) / S];
      const bottom = () => [(i + cut(d, c)) / S, (j + 1) / S], left = () => [i / S, (j + cut(a, d)) / S];
      const seg = (p, q) => out.push(p[0], p[1], q[0], q[1]);
      switch (m) {
        case 1: case 14: seg(left(), top()); break;
        case 2: case 13: seg(top(), right()); break;
        case 3: case 12: seg(left(), right()); break;
        case 4: case 11: seg(right(), bottom()); break;
        case 6: case 9: seg(top(), bottom()); break;
        case 7: case 8: seg(left(), bottom()); break;
        case 5: seg(left(), top()); seg(right(), bottom()); break;
        case 10: seg(top(), right()); seg(left(), bottom()); break;
      }
    }
    return out;
  }
  // Save codec: 'M1', S, W, H, then runs of (gap, length, bytes) over the override vertices.
  function encode() {
    const bytes = [77, 49, S];
    const varint = n => { while (n >= 128) { bytes.push((n & 127) | 128); n = Math.floor(n / 128); } bytes.push(n); };
    varint(W); varint(H);
    let last = 0, i = 0; const total = VW * VH;
    while (i < total) {
      if (!OF[i]) { i++; continue; }
      let end = i; while (end < total && OF[end] && end - i < 4096) end++;
      varint(i - last); varint(end - i);
      for (let k = i; k < end; k++) bytes.push(D[k]);
      last = end; i = end;
    }
    return b64encode(Uint8Array.from(bytes));
  }
  function decode(text) {
    if (typeof text !== 'string' || !text) return 0;
    const bytes = b64decode(text); let at = 3;
    if (bytes.length < 5 || bytes[0] !== 77 || bytes[1] !== 49 || bytes[2] !== S) return 0;
    const varint = () => { let n = 0, mul = 1, b; do { if (at >= bytes.length) throw Error('short'); b = bytes[at++]; n += (b & 127) * mul; mul *= 128; } while (b & 128); return n; };
    let restored = 0;
    try {
      if (varint() !== W || varint() !== H) return 0;
      let pos = 0; const total = VW * VH;
      while (at < bytes.length) {
        pos += varint(); const len = varint();
        if (pos + len > total || at + len > bytes.length) throw Error('range');
        for (let k = 0; k < len; k++) { const idx = pos + k; if (!OF[idx]) { OF[idx] = 1; overrides++; } D[idx] = bytes[at++]; restored++; }
        pos += len;
      }
    } catch (_) { /* a damaged tail keeps what was read; the tile world stays authoritative */ }
    for (let c = 0; c < CX * CY; c++) dirty.add(c);
    return restored;
  }
  return {
    ISO, S, CH, CV, CX, CY, VW, VH, W, H,
    sample, solidAt, damage, dens, tileFrac, carve, beforeTileChange, afterTileChange, cleanupSlivers,
    raster, contours, encode, decode, wobble, vnoise,
    overrideCount: () => overrides,
    takeDirty: () => { const list = [...dirty]; dirty.clear(); return list; },
    // [tile index, Q, tile index, Q, ...] removed since the last call
    takeVolume: () => { const list = []; for (const [k, q] of volume) list.push(k, q); volume.clear(); return list; },
    invalidateAll: () => { built.fill(0); for (let c = 0; c < CX * CY; c++) dirty.add(c); },
  };
}

// Volume-unit reward ledger, kept apart from the terrain. Every tile is a deposit of UNIT Q of
// its material. Rock removed while the tile stands is credited to its material as it goes, and
// when the tile gives way the rest of its UNIT is credited, so one tile is worth exactly UNIT
// however it was dug. Per material: r = Q removed, c = tiles collected, x = bonus items granted,
// p = items paid. Items are paid for collected tiles only: due = c + x - p (rock shaved off a
// tile that still stands is on record but pays nothing until that tile is collected). Items are
// paid one at a time and only while canPay allows, so what cannot be carried stays due.
const UNIT = 64, LOG_MAX = 32, KIND = /^[a-z]{1,16}$/;
function createLedger() {
  let acct = {}, open = new Map(), log = [], seq = 0, released = null;
  const account = kind => { if (!KIND.test(kind)) throw Error('bad material'); return acct[kind] || (acct[kind] = { r: 0, c: 0, x: 0, p: 0 }); };
  const due = kind => { const a = acct[kind]; return a ? a.c + a.x - a.p : 0; };
  // rock removed from a standing tile; returns the Q actually credited (never more than the tile holds)
  function credit(kind, cell, q) {
    const cur = open.get(cell) || 0, add = Math.max(0, Math.min(Math.round(q), UNIT - cur));
    if (add <= 0) return 0;
    open.set(cell, cur + add); account(kind).r += add;
    return add;
  }
  // the tile at cell left the tile world: remember what it had been credited until close() asks
  function release(cell) {
    const q = open.get(cell) || 0; open.delete(cell); released = { cell, q };
    return q;
  }
  // the tile gave way through the reward path: credit the rest of its UNIT and count the tile
  function close(kind, cell) {
    let prior = open.get(cell) || 0; open.delete(cell);
    if (released && released.cell === cell) prior = Math.max(prior, released.q);
    released = null;
    const rest = Math.max(0, UNIT - prior), a = account(kind); a.r += rest; a.c++;
    return rest;
  }
  function bonus(kind, n) { account(kind).x += n === undefined ? 1 : n; }
  // pay what is due; canPay(kind) is asked before every single item
  function settle(canPay, pay, where) {
    let paid = 0;
    for (const kind of Object.keys(acct)) {
      let n = 0;
      while (due(kind) > 0 && canPay(kind)) { acct[kind].p++; n++; pay(kind); }
      if (n) { paid += n; log.push([++seq, kind, n, where ? where.x : -1, where ? where.y : -1, acct[kind].r, acct[kind].p]); }
    }
    if (log.length > LOG_MAX) log = log.slice(log.length - LOG_MAX);
    return paid;
  }
  function encode() {
    const bytes = [], cells = [...open.keys()].sort((a, b) => a - b);
    const varint = n => { while (n >= 128) { bytes.push((n & 127) | 128); n = Math.floor(n / 128); } bytes.push(n); };
    let last = 0;
    for (const c of cells) { varint(c - last); bytes.push(open.get(c)); last = c; }
    const a = {}; for (const k of Object.keys(acct)) a[k] = [acct[k].r, acct[k].c, acct[k].x, acct[k].p];
    return { a, o: b64encode(Uint8Array.from(bytes)), l: log.map(e => e.slice()), n: seq };
  }
  // returns false (and stays empty) when the stored ledger does not hold together
  function decode(raw) {
    acct = {}; open = new Map(); log = []; seq = 0; released = null;
    try {
      if (!raw || typeof raw !== 'object' || typeof raw.a !== 'object' || Array.isArray(raw.a) || typeof raw.o !== 'string') throw Error('shape');
      const nextAcct = {}, nextOpen = new Map();
      const names = Object.keys(raw.a); if (names.length > 40) throw Error('materials');
      for (const k of names) {
        const v = raw.a[k];
        if (!KIND.test(k) || !Array.isArray(v) || v.length !== 4) throw Error('account');
        const [r, c, x, p] = v;
        if (v.some(n => !Number.isSafeInteger(n) || n < 0)) throw Error('numbers');
        if (c * UNIT > r) throw Error('more tiles than volume');
        if (p > c + x) throw Error('paid more than collected');
        nextAcct[k] = { r, c, x, p };
      }
      const bytes = b64decode(raw.o); let at = 0, cell = 0;
      while (at < bytes.length) {
        let n = 0, mul = 1, b;
        do { if (at >= bytes.length) throw Error('short'); b = bytes[at++]; n += (b & 127) * mul; mul *= 128; } while (b & 128);
        if (at >= bytes.length) throw Error('short');
        cell += n; const q = bytes[at++];
        if (q <= 0 || q > UNIT || nextOpen.has(cell)) throw Error('open');
        nextOpen.set(cell, q);
      }
      acct = nextAcct; open = nextOpen;
      if (Array.isArray(raw.l)) log = raw.l.filter(e => Array.isArray(e) && e.length === 7 && KIND.test(e[1]) && e.every((v, i) => i === 1 || Number.isFinite(v))).slice(-LOG_MAX).map(e => e.slice());
      seq = Number.isSafeInteger(raw.n) && raw.n >= 0 ? raw.n : log.length;
      return true;
    } catch (_) { acct = {}; open = new Map(); log = []; seq = 0; return false; }
  }
  return {
    UNIT, credit, release, close, bonus, due, settle, encode, decode,
    account: kind => (acct[kind] ? { ...acct[kind], due: due(kind) } : { r: 0, c: 0, x: 0, p: 0, due: 0 }),
    kinds: () => Object.keys(acct),
    openQ: cell => open.get(cell) || 0,
    openCount: () => open.size,
    openTotal: () => { let t = 0; for (const q of open.values()) t += q; return t; },
    log: () => log.map(e => e.slice()),
  };
}

module.exports = { create, createLedger, UNIT, ISO, b64encode, b64decode };
