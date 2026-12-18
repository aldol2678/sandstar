'use strict';
// node --test tools/mining-mesh/core.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const { create, ISO, b64encode, b64decode } = require('./core.js');

// A small tile world: air above row 10, rock below, a fixed slab at x 2..4 on row 10.
function world(extra = {}) {
  const tiles = new Map();
  const W = 48, H = 32;
  const code = (x, y) => {
    if (x < 0 || x >= W || y >= H) return 2;
    if (y < 0) return 0;
    const k = y * W + x;
    if (tiles.has(k)) return tiles.get(k);
    if (y === 10 && x >= 2 && x <= 4) return 2;
    return y >= 10 ? 1 : 0;
  };
  const amp = (x, y) => (code(x, y) === 2 || code(x - 1, y) === 2 || code(x + 1, y) === 2 || code(x, y - 1) === 2 || code(x, y + 1) === 2 ? 0 : y <= 10 ? 0 : 1);
  const core = create({ W, H, S: 4, CH: 8, seed: 12345, host: { code, amp }, ...extra });
  return { core, tiles, W, H, code };
}

test('base field follows the tile world', () => {
  const { core } = world();
  assert.equal(core.solidAt(20.5, 5.5), false, 'open sky');
  assert.equal(core.solidAt(20.5, 12.5), true, 'deep rock');
  assert.equal(core.sample(20.5, 12.5), 255);
  assert.equal(core.sample(20.5, 5.5), 0);
  assert.equal(core.tileFrac(20, 12), 1);
  assert.equal(core.tileFrac(20, 5), 0);
  assert.equal(core.overrideCount(), 0, 'an untouched world stores nothing');
});

test('the walking surface stays where the tiles put it', () => {
  const { core } = world();
  // amp is 0 on the surface row: the iso-line sits on the tile edge (y = 10) everywhere
  for (let x = 8.5; x < 40; x += 0.37) {
    assert.equal(core.solidAt(x, 9.8), false, `air just above the ground at x=${x}`);
    assert.equal(core.solidAt(x, 10.2), true, `rock just below the ground at x=${x}`);
  }
});

test('same seed gives the same field, another seed moves interior walls only', () => {
  const tilesWithCave = w => { for (let x = 20; x < 26; x++) for (let y = 16; y < 19; y++) w.tiles.set(y * w.W + x, 0); };
  const a = world(), b = world(), c = world({ seed: 777 });
  [a, b, c].forEach(tilesWithCave);
  let same = true, differs = false;
  for (let y = 15; y < 20; y += 0.25) for (let x = 19; x < 27; x += 0.25) {
    if (a.core.sample(x, y) !== b.core.sample(x, y)) same = false;
    if (a.core.sample(x, y) !== c.core.sample(x, y)) differs = true;
  }
  assert.ok(same, 'deterministic for one seed');
  assert.ok(differs, 'the cave wall wobble depends on the seed');
});

test('carving removes rock at the aim point, not a whole tile', () => {
  const { core } = world();
  // aim at the corner shared by tiles (20..21, 12..13)
  const res = core.carve({ ax: 21, ay: 13, R: 0.72, inner: 0.45, amount: 1, factorOf: () => 2 });
  assert.ok(res.changed > 0);
  assert.equal(core.solidAt(21, 13), false, 'the aim point is open');
  assert.equal(core.solidAt(21 + 0.9, 13), true, 'rock outside the brush is untouched');
  for (const [tx, ty] of [[20, 12], [21, 12], [20, 13], [21, 13]]) {
    const f = core.tileFrac(tx, ty);
    assert.ok(f > 0.3 && f < 1, `tile ${tx},${ty} is partly dug (${f})`);
  }
  assert.equal(core.tileFrac(23, 13), 1);
});

test('a tile with factor 0 cannot be broken from next door', () => {
  const { core } = world();
  // tiles with x >= 21 are protected (a fixed tile, or ore the cargo cannot take)
  const protect = tx => (tx >= 21 ? 0 : 1);
  for (const [ax, ay] of [[21, 13.5], [21.5, 13], [21.5, 14], [22, 13.5]]) core.carve({ ax, ay, R: 0.72, inner: 0.45, amount: 50, factorOf: protect });
  assert.equal(core.sample(21.5, 13.5), 255, 'the inside of the protected tile is untouched');
  assert.equal(core.sample(21.25, 13.5), 255);
  // only the border shared with a diggable tile can be shaved: never below the break threshold of 0.5
  assert.ok(core.tileFrac(21, 13) >= 0.5625, `protected tile keeps its rock (${core.tileFrac(21, 13)})`);
  assert.equal(core.tileFrac(22, 13), 1, 'a protected tile surrounded by protected tiles is whole');
  assert.ok(core.tileFrac(20, 13) < 0.5, 'the diggable neighbour is dug');
});

test('a stroke carves a capsule along the tool path', () => {
  const { core } = world();
  core.carve({ ax: 20.5, ay: 13.5, bx: 23.5, by: 14.5, R: 0.5, inner: 0.6, amount: 5, factorOf: () => 1 });
  for (let t = 0; t <= 1; t += 0.1) assert.equal(core.solidAt(20.5 + 3 * t, 13.5 + t), false, `open along the stroke at t=${t}`);
  assert.equal(core.solidAt(22, 12.9), true, 'rock beside the stroke stays');
  assert.equal(core.solidAt(22, 15.2), true);
});

test('force carving cuts the profile once and is idempotent', () => {
  const { core } = world();
  core.carve({ ax: 20.5, ay: 12.5, R: 0.78, inner: 0.5, force: true, factorOf: () => 1 });
  const snap = core.encode();
  const again = core.carve({ ax: 20.5, ay: 12.5, R: 0.78, inner: 0.5, force: true, factorOf: () => 1 });
  assert.equal(again.changed, 0);
  assert.equal(core.encode(), snap);
  assert.ok(core.tileFrac(20, 12) < 0.5);
});

test('removing a tile keeps the leftover rock where it was', () => {
  const w = world(), { core } = w;
  core.carve({ ax: 20.3, ay: 12.5, R: 0.6, inner: 0.5, amount: 5, factorOf: () => 1 });
  const before = [];
  for (let y = 11.5; y <= 13.5; y += 0.25) for (let x = 19.5; x <= 21.75; x += 0.25) before.push(core.sample(x, y));
  core.beforeTileChange(20, 12);
  w.tiles.set(12 * w.W + 20, 0);
  core.afterTileChange(20, 12, false);
  const after = [];
  for (let y = 11.5; y <= 13.5; y += 0.25) for (let x = 19.5; x <= 21.75; x += 0.25) after.push(core.sample(x, y));
  assert.deepEqual(after, before, 'the surface does not jump when the tile leaves the tile world');
});

test('placing a tile back fills it completely', () => {
  const w = world(), { core } = w;
  core.carve({ ax: 20.5, ay: 12.5, R: 0.9, inner: 0.7, amount: 9, factorOf: () => 1 });
  core.beforeTileChange(20, 12); w.tiles.set(12 * w.W + 20, 0); core.afterTileChange(20, 12, false);
  assert.ok(core.tileFrac(20, 12) < 0.2);
  core.beforeTileChange(20, 12); w.tiles.set(12 * w.W + 20, 1); core.afterTileChange(20, 12, true);
  assert.equal(core.tileFrac(20, 12), 1);
  assert.equal(core.sample(20.5, 12.5), 255);
});

test('small floating slivers are removed, guarded ones stay', () => {
  const { core } = world();
  // leave an island around (22.5, 14.5): cut a ring around it
  for (let a = 0; a < Math.PI * 2; a += 0.2) core.carve({ ax: 22.5 + Math.cos(a) * 0.9, ay: 14.5 + Math.sin(a) * 0.9, R: 0.45, inner: 0.9, amount: 9, factorOf: () => 1 });
  assert.equal(core.solidAt(22.5, 14.5), true, 'the island exists');
  assert.equal(core.cleanupSlivers(20.5, 12.5, 24.5, 16.5, 12, () => true), 0, 'a guarded island is kept');
  assert.equal(core.solidAt(22.5, 14.5), true);
  assert.ok(core.cleanupSlivers(20.5, 12.5, 24.5, 16.5, 12) >= 1);
  assert.equal(core.solidAt(22.5, 14.5), false, 'the island is gone');
});

test('save codec round-trips the dug surface', () => {
  const a = world(), b = world();
  a.core.carve({ ax: 20.5, ay: 13.5, bx: 26.2, by: 15.1, R: 0.72, inner: 0.45, amount: 0.6, factorOf: () => 1 });
  a.core.carve({ ax: 30, ay: 11, R: 1, inner: 0.3, amount: 2, factorOf: () => 1 });
  const text = a.core.encode();
  assert.match(text, /^[A-Za-z0-9+/]+=*$/);
  assert.equal(b.core.decode(text), a.core.overrideCount());
  for (let y = 9; y < 18; y += 0.25) for (let x = 18; x < 33; x += 0.25) assert.equal(b.core.sample(x, y), a.core.sample(x, y));
  assert.equal(b.core.encode(), text);
});

test('a damaged or foreign save field is ignored', () => {
  const { core } = world();
  assert.equal(core.decode(''), 0);
  assert.equal(core.decode(null), 0);
  assert.equal(core.decode('not base64 at all !!'), 0);
  assert.equal(core.decode(b64encode(Uint8Array.from([77, 49, 8, 48, 32]))), 0, 'another resolution');
  assert.equal(core.decode(b64encode(Uint8Array.from([77, 49, 4, 20, 20]))), 0, 'another world size');
  // a run that points past the end of the field
  assert.equal(core.decode(b64encode(Uint8Array.from([77, 49, 4, 48, 32, 255, 255, 255, 127, 4, 1, 2, 3, 4]))), 0);
  assert.equal(core.overrideCount(), 0);
  assert.equal(core.sample(20.5, 12.5), 255);
});

test('contours close around a hole and cross chunk borders without a seam', () => {
  const { core } = world();
  // chunk border at x = 16 (CH 8): carve right on it
  core.carve({ ax: 16, ay: 13.5, R: 0.72, inner: 0.5, amount: 9, factorOf: () => 1 });
  const left = core.contours(1, 1), right = core.contours(2, 1);
  assert.ok(left.length > 0 && right.length > 0, 'both chunks see the hole');
  const ends = segs => { const pts = []; for (let i = 0; i < segs.length; i += 4) pts.push([segs[i], segs[i + 1]], [segs[i + 2], segs[i + 3]]); return pts; };
  const onBorder = pts => pts.filter(q => Math.abs(q[0] - 16) < 1e-9).map(q => q[1].toFixed(6)).sort();
  assert.deepEqual(onBorder(ends(left)), onBorder(ends(right)), 'the outline meets at the same points on the border');
  // the ground line (y = 10) and the top and bottom of the hole
  assert.equal(onBorder(ends(left)).length, 3);
  // every segment endpoint lies on the iso level
  for (const q of ends(left).concat(ends(right))) assert.ok(Math.abs(core.sample(q[0], q[1]) - ISO) < 1.5, `iso at ${q}`);
});

test('raster agrees with point samples', () => {
  const { core } = world();
  core.carve({ ax: 12.3, ay: 12.6, R: 0.8, inner: 0.4, amount: 1, factorOf: () => 1 });
  const res = 16, margin = 2, size = 8 * res + margin * 2;
  const d = new Float32Array(size * size), dmg = new Float32Array(size * size);
  assert.equal(core.raster(1, 1, res, margin, d, dmg), size);
  for (const [tx, ty] of [[70, 76], [10, 10], [100, 40], [72, 80]]) {
    const x = 8 + (tx - margin + 0.5) / res, y = 8 + (ty - margin + 0.5) / res;
    assert.ok(Math.abs(d[ty * size + tx] - core.sample(x, y)) < 1e-3);
  }
  assert.ok(dmg.some(v => v > 0), 'damage shows where rock was knocked off');
});

test('base64 helpers round-trip every length', () => {
  for (let n = 0; n < 9; n++) {
    const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 73 + 11) & 255);
    assert.deepEqual([...b64decode(b64encode(bytes))], [...bytes]);
  }
});
