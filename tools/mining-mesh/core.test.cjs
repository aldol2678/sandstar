'use strict';
// node --test tools/mining-mesh/core.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const { create, createLedger, UNIT, ISO, b64encode, b64decode } = require('./core.js');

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

test('a kept tile (factor below 0) is not touched at all, edges and open face included', () => {
  const { core } = world();
  // open a pocket next to tile (20,12) so that it has a free face, then mark it as kept
  for (let k = 0; k < 400; k++) core.carve({ ax: 19.5, ay: 12.5, R: 0.6, inner: 0.5, amount: 0.05 });
  const frac0 = core.tileFrac(20, 12);
  const snap = []; for (let y = 11.75; y <= 13.25; y += 0.25) for (let x = 19.75; x <= 21.25; x += 0.25) snap.push(core.sample(x, y));
  const kept = (tx, ty) => (tx === 20 && ty === 12 ? -1 : 1);
  let changedElsewhere = 0;
  for (const [ax, ay] of [[20.5, 12.5], [20.02, 12.5], [20.5, 12.02], [20.98, 12.98], [19.9, 12.5], [20.5, 11.9], [21.1, 12.5], [20.5, 13.1]]) {
    for (let k = 0; k < 300; k++) changedElsewhere += core.carve({ ax, ay, R: 1, inner: 0.5, amount: 0.05, factorOf: kept }).changed;
  }
  assert.ok(changedElsewhere > 0, 'the neighbours were dug');
  assert.equal(core.tileFrac(20, 12), frac0, 'the kept tile has all of its rock');
  // its own vertices, and the air vertices one step outside it (where its open face ends), are as they were
  let at = 0, own = 0, air = 0;
  for (let y = 11.75; y <= 13.25; y += 0.25) for (let x = 19.75; x <= 21.25; x += 0.25) {
    const inside = x >= 20 && x <= 21 && y >= 12 && y <= 13;
    if (inside) { own++; assert.equal(core.sample(x, y), snap[at], `vertex (${x}, ${y}) of the kept tile is unchanged`); }
    else if (snap[at] < ISO) { air++; assert.equal(core.sample(x, y), snap[at], `air vertex (${x}, ${y}) next to the kept tile is unchanged`); }
    at++;
  }
  assert.equal(own, 25); assert.ok(air >= 3, 'the pocket gave it an open face');
  assert.ok(core.tileFrac(21, 12) < 0.5 && core.tileFrac(20, 13) < 0.5, 'tiles next to it still give way');
  // a tile between two kept tiles can still be dug out
  const { core: c2 } = world();
  const two = (tx, ty) => (ty === 14 && (tx === 19 || tx === 21) ? -1 : 1);
  for (let k = 0; k < 600; k++) c2.carve({ ax: 20.5, ay: 14.5, R: 0.72, inner: 0.45, amount: 0.05, factorOf: two });
  assert.ok(c2.tileFrac(20, 14) < 0.5, 'the tile between two kept tiles gives way');
  assert.equal(c2.tileFrac(19, 14), 1); assert.equal(c2.tileFrac(21, 14), 1);
});

test('removed rock is counted in volume units: a whole tile is UNIT', () => {
  const { core } = world();
  core.takeVolume();
  // cut one tile out completely, and nothing else: its own factor only
  const only = (tx, ty) => (tx === 20 && ty === 14 ? 1 : 0);
  for (let k = 0; k < 400; k++) core.carve({ ax: 20.5, ay: 14.5, R: 1.2, inner: 0.9, amount: 0.05, factorOf: only });
  assert.equal(core.tileFrac(20, 14), 0);
  const vol = core.takeVolume(), byTile = new Map();
  for (let i = 0; i < vol.length; i += 2) byTile.set(vol[i], vol[i + 1]);
  assert.equal(byTile.get(14 * 48 + 20), UNIT, 'all of the tile');
  // the edges it shares were cut too, and those shares went to the neighbours
  assert.equal(byTile.get(14 * 48 + 19), 2 * 3 + 1 * 2, 'left neighbour: three edge vertices and two corners');
  assert.equal(byTile.get(13 * 48 + 19), 1, 'diagonal neighbour: one corner');
  let total = 0; for (const q of byTile.values()) total += q;
  assert.equal(total, 25 * 4, '25 vertices, 4 units each');
  assert.deepEqual(core.takeVolume(), [], 'taken once');
  for (let k = 0; k < 50; k++) core.carve({ ax: 20.5, ay: 14.5, R: 1.2, inner: 0.9, amount: 0.05, factorOf: only });
  assert.deepEqual(core.takeVolume(), [], 'air cannot be removed again');
});

test('ledger: one tile pays one unit however it is dug', () => {
  const L = createLedger(); let items = 0; const pay = () => { items++; };
  // whole tiles with nothing credited before
  for (let c = 0; c < 5; c++) { L.release(c); L.close('copper', c); L.settle(() => true, pay); }
  assert.equal(items, 5);
  // dug bit by bit, then the rest when it gives way
  L.credit('copper', 100, 10); L.credit('copper', 100, 23); L.settle(() => true, pay);
  assert.equal(items, 5); assert.equal(L.openQ(100), 33);
  L.release(100); assert.equal(L.close('copper', 100), UNIT - 33); L.settle(() => true, pay);
  assert.equal(items, 6); assert.equal(L.openQ(100), 0);
  assert.deepEqual(L.account('copper'), { r: 6 * UNIT, c: 6, x: 0, p: 6, due: 0 });
  // closing the same cell again without a tile in between cannot happen in the game; a new tile there is a new deposit
  L.release(100); L.close('copper', 100); L.settle(() => true, pay);
  assert.equal(items, 7);
});

test('ledger: rock shaved off standing tiles is on record but pays nothing until a tile is collected', () => {
  const L = createLedger(); let items = 0; const pay = () => { items++; };
  L.credit('iron', 1, 30); L.credit('iron', 2, 30); L.credit('iron', 3, 30); L.credit('iron', 4, 60); L.settle(() => true, pay);
  assert.equal(items, 0, '150 units shaved off four standing tiles: more than two tiles of volume, no item');
  assert.deepEqual(L.account('iron'), { r: 150, c: 0, x: 0, p: 0, due: 0 });
  // the tiles give way later: each adds only what it had left, and each pays one item
  for (const [n, c] of [[1, 1], [2, 2], [3, 3]]) {
    L.release(c); assert.equal(L.close('iron', c), UNIT - 30); L.settle(() => true, pay);
    assert.equal(items, n);
  }
  assert.deepEqual(L.account('iron'), { r: 3 * UNIT + 60, c: 3, x: 0, p: 3, due: 0 });
  assert.equal(L.openQ(4), 60, 'the fourth tile still stands with its record');
});

test('ledger: a tile is never credited more than it holds', () => {
  const L = createLedger();
  assert.equal(L.credit('stone', 7, 50), 50);
  assert.equal(L.credit('stone', 7, 50), 14, 'capped at UNIT');
  assert.equal(L.credit('stone', 7, 5), 0);
  L.release(7); assert.equal(L.close('stone', 7), 0);
  assert.equal(L.account('stone').r, UNIT);
  // a tile that left the tile world without the reward path keeps what was credited and no more
  L.credit('stone', 8, 20); L.release(8); L.release(9);
  assert.equal(L.account('stone').r, UNIT + 20);
  assert.equal(L.openQ(8), 0);
  assert.equal(L.close('stone', 10), UNIT, 'the remembered release belongs to another cell');
});

test('ledger: what cannot be carried stays due and is paid later, one item at a time', () => {
  const L = createLedger(); let items = 0, room = 1; const pay = () => { items++; room--; };
  L.release(1); L.close('copper', 1); L.release(2); L.close('copper', 2); L.bonus('copper');
  assert.equal(L.account('copper').due, 3);
  assert.equal(L.settle(() => room > 0, pay, { x: 4, y: 5 }), 1);
  assert.equal(items, 1); assert.equal(L.account('copper').due, 2, 'two items wait');
  assert.equal(L.settle(() => room > 0, pay), 0);
  room = 5; assert.equal(L.settle(() => room > 0, pay), 2);
  assert.equal(items, 3); assert.equal(L.account('copper').due, 0);
  assert.equal(L.settle(() => true, pay), 0, 'nothing is paid twice');
  const log = L.log();
  assert.equal(log.length, 2); assert.deepEqual(log[0].slice(0, 5), [1, 'copper', 1, 4, 5]);
});

test('ledger: save round trip, and a broken ledger is refused as a whole', () => {
  const L = createLedger(); let items = 0;
  L.credit('copper', 12, 17); L.credit('dirt', 40000, 63); L.credit('dirt', 98303, 1); L.release(5); L.close('dirt', 5); L.bonus('copper', 2);
  L.settle(k => k === 'dirt', () => { items++; }, { x: 1, y: 2 });
  const saved = JSON.parse(JSON.stringify(L.encode()));
  const M = createLedger(); assert.equal(M.decode(saved), true);
  assert.deepEqual(M.encode(), saved);
  assert.equal(M.openQ(12), 17); assert.equal(M.openQ(40000), 63); assert.equal(M.openQ(98303), 1); assert.equal(M.openCount(), 3);
  assert.equal(items, 1);
  assert.deepEqual(M.account('copper'), { r: 17, c: 0, x: 2, p: 0, due: 2 });
  assert.deepEqual(M.account('dirt'), { r: UNIT + 64, c: 1, x: 0, p: 1, due: 0 });
  for (const bad of [null, {}, { a: [], o: '' }, { a: { copper: [64, 1, 0, 2] }, o: '' }, { a: { copper: [63, 1, 0, 0] }, o: '' }, { a: { copper: [64, 0, 1] }, o: '' }, { a: { copper: [-1, 0, 0, 0] }, o: '' },
    { a: { 'Bad Name': [0, 0, 0, 0] }, o: '' }, { a: { copper: [1.5, 0, 0, 0] }, o: '' }, { a: {}, o: b64encode(Uint8Array.from([3, 0])) }, { a: {}, o: b64encode(Uint8Array.from([3, 65])) }, { a: {}, o: b64encode(Uint8Array.from([3])) }]) {
    const N = createLedger(); N.credit('iron', 1, 5);
    assert.equal(N.decode(bad), false, JSON.stringify(bad));
    assert.equal(N.kinds().length, 0, 'empty after a refused ledger'); assert.equal(N.openCount(), 0);
  }
});
