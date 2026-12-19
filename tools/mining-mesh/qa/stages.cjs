// Stage checks for the continuous mine terrain, baseline build next to the mesh build.
//   node tools/mining-mesh/qa/stages.cjs <baseline-url> <mesh-url> <outdir> [section,section...]
// Sections: whole, collision, rope, tools, rewards, save, mobile. Local preview only.
const fs = require('fs');
const path = require('path');
const lib = require('./lib.cjs');

const [baseUrl, meshUrl, out] = [process.argv[2], process.argv[3], process.argv[4] || '.'];
const only = process.argv[5] ? process.argv[5].split(',') : null;
// the tile build saves under the official key; the mesh lab build reads it as a copy and writes only its own key
const BASE_KEY = 'sandstar-p1-world-v1:official-m25d', LAB_KEY = 'sandstar-p1-world-v1:mesh-lab-v1';
fs.mkdirSync(out, { recursive: true });
const lines = [], results = [];
const say = s => { lines.push(s); console.log(s); };
const check = (section, name, ok, detail = '') => { results.push({ section, name, ok: !!ok, detail }); say(`${ok ? 'PASS' : 'FAIL'} [${section}] ${name}${detail ? ' — ' + detail : ''}`); };
const note = (section, name, detail) => { results.push({ section, name, ok: null, detail }); say(`INFO [${section}] ${name} — ${detail}`); };
const j = v => JSON.stringify(v);

const get = page => page.evaluate(() => window.__sandstarDebug.get());
const mesh = page => page.evaluate(() => (window.__sandstarMesh ? window.__sandstarMesh.state() : null));
const teleport = async (page, x, y, settle = 1100) => { await page.evaluate(([x, y]) => window.__sandstarDebug.teleport(x, y), [x, y]); await page.waitForTimeout(settle); };
// page position of a world point; the camera is centred on the miner once it has settled
async function at(page, x, y) {
  const box = await page.locator('#world').boundingBox(), g = await get(page);
  return { x: box.x + box.width * .5 + (x - g.x) * 27, y: box.y + box.height * .48 + (y - g.y) * 27 };
}
async function holdAt(page, x, y, ms, until) {
  const q = await at(page, x, y);
  await page.mouse.move(q.x, q.y); await page.waitForTimeout(120);
  const t0 = Date.now(); await page.mouse.down();
  let hit = null;
  while (Date.now() - t0 < ms) { await page.waitForTimeout(40); if (until && hit === null && await until()) { hit = Date.now() - t0; break; } }
  await page.mouse.up(); await page.waitForTimeout(150);
  return hit;
}
const padHold = async (s, dx, dy, ms) => {
  const pad = await s.page.locator('#mineDirectPad').boundingBox(), c = { x: pad.x + pad.width / 2, y: pad.y + pad.height / 2 };
  if (s.mobile) {
    const cdp = await s.context.newCDPSession(s.page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [c] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: c.x + dx * 28, y: c.y + dy * 28 }] });
    await s.page.waitForTimeout(ms);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else {
    await s.page.mouse.move(c.x + dx * pad.width * .3, c.y + dy * pad.height * .3); await s.page.mouse.down(); await s.page.waitForTimeout(ms); await s.page.mouse.up();
  }
  await s.page.waitForTimeout(250);
};
const both = async (browser, mode, fn) => {
  const r = {};
  for (const [label, url] of [['base', baseUrl], ['mesh', meshUrl]]) {
    const s = await lib.freshMine(browser, url, mode);
    try { r[label] = await fn(s, label); r[label].problems = s.problems.slice(); } finally { await s.context.close(); }
  }
  return r;
};
// Stand inside rock and clear a two-tile pocket around the miner with tile rules (the debug
// mine call only reaches tiles next to the miner), all in one frame.
const pocket = async (page, x, y) => { await page.evaluate(([x, y]) => { const d = window.__sandstarDebug; d.teleport(x + .5, y + .98); d.mine(x, y); d.mine(x, y - 1); }, [x, y]); await page.waitForTimeout(1100); };
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const ratio = (a, b) => (b ? a / b : a ? Infinity : 1);

const SECTIONS = {
  // M3: the whole mine, not just the entrance
  async whole(browser) {
    const s = await lib.freshMine(browser, meshUrl, 'pc');
    try {
      const page = s.page;
      const spots = [[46, 78], [130, 92], [255, 120], [380, 104], [470, 150], [20, 110], [500, 80]];
      for (const [cx, cy] of spots) {
        const r = await page.evaluate(([cx, cy]) => {
          const d = window.__sandstarDebug, m = window.__sandstarMesh, AIR = new Set([null, undefined, 'torch']);
          let cells = 0, bad = 0; const examples = [];
          for (let y = cy - 14; y <= cy + 14; y++) for (let x = cx - 20; x <= cx + 20; x++) {
            if (x < 0 || y < 1 || x >= 512 || y >= 191) continue;
            const t = d.tile(x, y), want = !AIR.has(t) && t !== 'bed' && t !== 'chest' && t !== 'wood';
            if (t === 'wood' || t === 'bed' || t === 'chest') continue;
            cells++;
            if (m.solid(x + .5, y + .5) !== want) { bad++; if (examples.length < 4) examples.push([x, y, t]); }
          }
          return { cells, bad, examples };
        }, [cx, cy]);
        check('whole', `tile centres agree with the density field around X${cx} Y${cy}`, r.cells > 0 && r.bad === 0, `${r.cells} cells, ${r.bad} differ ${r.bad ? j(r.examples) : ''}`);
      }
      // dig far from the entrance, in stone
      const far = await page.evaluate(() => {
        const d = window.__sandstarDebug;
        for (let y = 100; y < 150; y++) for (let x = 250; x < 300; x++) if (d.tile(x, y) === 'stone' && d.tile(x + 1, y) === 'stone' && d.tile(x, y - 1) === 'stone' && d.tile(x, y + 1) === 'stone' && d.tile(x + 1, y + 1) === 'stone') return { x, y };
        return null;
      });
      await pocket(page, far.x, far.y);
      const g0 = await get(page), m0 = await mesh(page);
      check('whole', 'a tile removed by tile rules leaves a round hole the miner fits in', !(await page.evaluate(() => { const g = window.__sandstarDebug.get(); return window.__sandstarDebug.collides(g.x, g.y); })), `pocket at X${far.x} Y${far.y}`);
      const hit = await holdAt(page, far.x + 1.5, far.y + .5, 9000, async () => (await get(page)).mined > g0.mined);
      const g1 = await get(page), m1 = await mesh(page);
      check('whole', 'pointer digging works deep in the mine', g1.mined > g0.mined && m1.overrides > m0.overrides, `stone broke after ${hit} ms, overrides ${m0.overrides} -> ${m1.overrides}`);
      // frame pacing while the view scrolls over fresh chunks
      await teleport(page, 200.5, 60, 200);
      const fps = await page.evaluate(() => new Promise(res => { let n = 0; const t0 = performance.now(); const f = () => { n++; performance.now() - t0 < 2000 ? requestAnimationFrame(f) : res(n / 2); }; requestAnimationFrame(f); }));
      const m2 = await mesh(page);
      note('whole', 'frames per second while falling through unseen chunks (headless, software GL)', `${fps.toFixed(1)} fps, ${m2.pictures} chunk pictures cached, ${j(m2.stats)}`);
      check('whole', 'no page errors across the mine', s.problems.length === 0, j(s.problems.slice(0, 3)));
    } finally { await s.context.close(); }
    // kill switch
    const k = await lib.freshMine(browser, meshUrl + '?mesh=0', 'pc');
    try {
      const st = await mesh(k.page), g0 = await get(k.page);
      await teleport(k.page, 46.5, 78);
      await holdAt(k.page, 47.5, 78.5, 1200, async () => (await get(k.page)).mined > g0.mined);
      const g1 = await get(k.page), st1 = await mesh(k.page);
      check('whole', '?mesh=0 turns the mesh off and tile mining still works', st.enabled === false && st.on === false && g1.mined === g0.mined + 1 && st1.overrides === 0 && k.problems.length === 0, j({ enabled: st.enabled, on: st.on, mined: g1.mined - g0.mined, problems: k.problems.slice(0, 2) }));
    } finally { await k.context.close(); }
  },

  // M4: collision against the smooth surface
  async collision(browser) {
    const r = await both(browser, 'pc', async (s, label) => {
      const page = s.page, o = {};
      await teleport(page, 50.5, 78);
      const a = await get(page); await page.waitForTimeout(800); const b = await get(page);
      o.rest = { y0: a.y, y1: b.y };
      await page.keyboard.down('d'); await page.waitForTimeout(2500); await page.keyboard.up('d'); await page.waitForTimeout(300);
      const c = await get(page); o.walk = c.x - b.x; o.walkY = c.y;
      // drop from the sky: must land on the ground, not in it
      await teleport(page, 70.5, 62, 2600);
      const d = await get(page); o.land = d.y; o.landInside = await page.evaluate(() => { const g = window.__sandstarDebug.get(); return window.__sandstarDebug.collides(g.x, g.y); });
      // a pit dug with the pointer, then walk through it
      await teleport(page, 60.5, 78);
      const g0 = await get(page);
      await holdAt(page, 61.5, 78.5, 1500, async () => (await get(page)).mined > g0.mined);
      await teleport(page, 63.5, 78);
      await holdAt(page, 62.5, 78.5, 1500, async () => (await get(page)).mined > g0.mined + 1);
      await teleport(page, 60.5, 78);
      o.dug = (await get(page)).mined - g0.mined;
      let inside = 0, minX = 999, maxX = 0, maxY = 0, trace = [];
      await page.keyboard.down('d');
      for (let i = 0; i < 40; i++) { await page.waitForTimeout(75); const q = await page.evaluate(() => { const g = window.__sandstarDebug.get(); return { x: g.x, y: g.y, in: window.__sandstarDebug.collides(g.x, g.y) }; }); if (q.in) { inside++; if (!o.insideAt) o.insideAt = [q.x, q.y, i]; } minX = Math.min(minX, q.x); maxX = Math.max(maxX, q.x); maxY = Math.max(maxY, q.y); if (i % 5 === 0) trace.push([+q.x.toFixed(2), +q.y.toFixed(2)]); }
      await page.keyboard.up('d');
      o.pit = { inside, from: minX, to: maxX, deepest: maxY, trace };
      // protected station floor stays square and solid
      o.station = await page.evaluate(() => { const d = window.__sandstarDebug; const out = []; for (const x of [38.5, 41.5, 44.5, 55.5]) out.push([d.tile(Math.floor(x), 78), d.collides(x, 78.4), d.collides(x, 77.99)]); return out; });
      return o;
    });
    const b = r.base, m = r.mesh;
    check('collision', 'standing still does not sink or jitter', near(m.rest.y0, m.rest.y1, .01) && near(m.rest.y1, b.rest.y1, .03), `base y ${b.rest.y1.toFixed(3)}, mesh y ${m.rest.y1.toFixed(3)}`);
    check('collision', 'walking speed on flat ground matches the tile build', near(ratio(m.walk, b.walk), 1, .12) && near(m.walkY, b.walkY, .05), `base ${b.walk.toFixed(2)} tiles, mesh ${m.walk.toFixed(2)} tiles in 2.5 s`);
    check('collision', 'a long fall lands on the surface, not inside it', near(m.land, b.land, .06) && !m.landInside, `base y ${b.land.toFixed(3)}, mesh y ${m.land.toFixed(3)}`);
    check('collision', 'the miner is never inside rock while walking through a dug pit', m.pit.inside === 0 && m.dug >= 2 && b.dug === m.dug, `dug ${m.dug} (tile build ${b.dug}), inside ${m.pit.inside}x first at ${j(m.insideAt)}, mesh trace ${j(m.pit.trace)}`);
    check('collision', 'the miner walks down into the pit', m.pit.to - m.pit.from > 1 && m.pit.deepest > 78.5, `mesh x ${m.pit.from.toFixed(2)} -> ${m.pit.to.toFixed(2)}, deepest y ${m.pit.deepest.toFixed(2)}; tile build x ${b.pit.from.toFixed(2)} -> ${b.pit.to.toFixed(2)}, deepest y ${b.pit.deepest.toFixed(2)}`);
    note('collision', 'leaving a one-tile-deep pit by walking', `mesh ends at x ${m.pit.to.toFixed(2)} (${m.pit.to > 63.2 ? 'walks out over the rounded rim' : 'stops at the far wall'}), tile build ends at x ${b.pit.to.toFixed(2)}`);
    check('collision', 'protected station floor is the same square solid as before', j(m.station) === j(b.station), j(m.station));
    check('collision', 'no page errors', m.problems.length === 0 && b.problems.length === 0, j(m.problems.slice(0, 3)));
  },

  // M5: rope
  async rope(browser) {
    const r = await both(browser, 'pc', async (s, label) => {
      const page = s.page, o = {};
      await teleport(page, 60.5, 78);
      await padHold(s, 0, 1, 1500);
      const g = await get(page); o.depth = g.y;
      o.attached = await page.evaluate(() => { window.__sandstarDebug.rope(); return window.__sandstarDebug.mobility().rope; });
      const anchor = o.attached.anchor;
      if (o.attached.active && anchor) {
        // climb until the anchor rock is within reach, then knock it out with a tile rule
        await page.keyboard.down('w');
        await page.waitForFunction(a => { const d = window.__sandstarDebug; return d.canReach(a.x, a.y) || !d.mobility().rope.active; }, anchor, { timeout: 5000 });
        await page.keyboard.up('w');
        o.climbed = g.y - (await get(page)).y;
        Object.assign(o, await page.evaluate(a => { const d = window.__sandstarDebug, out = { anchorTile: d.tile(a.x, a.y), activeBefore: d.mobility().rope.active }; d.mine(a.x, a.y); out.anchorAfter = d.tile(a.x, a.y); return out; }, anchor));
        await page.waitForTimeout(400);
        o.afterBreak = await page.evaluate(() => window.__sandstarDebug.mobility().rope.active);
        o.inside = await page.evaluate(() => { const g = window.__sandstarDebug.get(); return window.__sandstarDebug.collides(g.x, g.y); });
      }
      return o;
    });
    const b = r.base, m = r.mesh;
    check('rope', 'the rope finds an anchor from the bottom of a pad-dug shaft', m.attached.active === true && b.attached.active === true, `base depth ${b.depth.toFixed(2)}, mesh depth ${m.depth.toFixed(2)}, mesh anchor ${j(m.attached.anchor && { x: m.attached.anchor.x, y: m.attached.anchor.y, sidestep: m.attached.anchor.meshX })}`);
    check('rope', 'climbing the rope moves the miner up the shaft', (m.climbed || 0) > .3 && !m.inside, `base ${(b.climbed || 0).toFixed(2)}, mesh ${(m.climbed || 0).toFixed(2)} tiles`);
    check('rope', 'the rope lets go when its anchor rock is removed', m.activeBefore === true && m.anchorAfter === null && m.afterBreak === false && b.activeBefore === true && b.afterBreak === false, `anchor ${m.anchorTile} -> ${m.anchorAfter}; active ${m.activeBefore} -> ${m.afterBreak} (tile build ${b.activeBefore} -> ${b.afterBreak})`);
    check('rope', 'no page errors', m.problems.length === 0 && b.problems.length === 0, j(m.problems.slice(0, 3)));
  },

  // M6: pickaxe, drill, hammer
  async tools(browser) {
    const r = await both(browser, 'pc', async (s, label) => {
      const page = s.page, o = {};
      let col = 58;
      for (const tool of ['pickaxe', 'drill', 'hammer']) {
        await page.evaluate(t => window.__sandstarDebug.setTool(t), tool);
        // dirt at the surface
        await teleport(page, col + .5, 78);
        let g0 = await get(page), m0 = await mesh(page);
        const dirt = await holdAt(page, col + 1.5, 78.5, 5000, async () => (await get(page)).mined > g0.mined);
        const m1 = await mesh(page);
        // stone: a pocket cut with tile rules, then the tool on the stone wall
        const spot = await page.evaluate(c => { const d = window.__sandstarDebug; for (let y = 90; y < 130; y++) for (let x = c; x < c + 40; x++) if ([[0, 0], [1, 0], [0, -1], [1, -1], [0, 1], [1, 1], [2, 0]].every(([a, b]) => d.tile(x + a, y + b) === 'stone')) return { x, y }; return null; }, 100 + (col - 58) * 15);
        await pocket(page, spot.x, spot.y);
        g0 = await get(page);
        const stone = await holdAt(page, spot.x + 1.5, spot.y + .5, 12000, async () => (await get(page)).mined > g0.mined);
        const g1 = await get(page);
        o[tool] = { dirt, stone, stoneGain: (g1.inv.stone || 0) - (g0.inv.stone || 0), brush: m0 ? m1.overrides - m0.overrides : null, tool: g1.tool };
        col += 3;
      }
      return o;
    });
    for (const tool of ['pickaxe', 'drill', 'hammer']) {
      const b = r.base[tool], m = r.mesh[tool];
      check('tools', `${tool}: dirt and stone both break`, m.dirt !== null && m.stone !== null && m.tool === tool, `mesh dirt ${m.dirt} ms, stone ${m.stone} ms; base dirt ${b.dirt} ms, stone ${b.stone} ms`);
      check('tools', `${tool}: time to break stone stays close to the tile build`, m.stone !== null && b.stone !== null && ratio(m.stone, b.stone) > .6 && ratio(m.stone, b.stone) < 1.6, `mesh/base ${ratio(m.stone, b.stone).toFixed(2)}`);
      check('tools', `${tool}: one stone tile gives the same stone as before`, m.stoneGain === b.stoneGain, `base +${b.stoneGain}, mesh +${m.stoneGain}`);
    }
    // drill on the direction pad: the first tile and the pace of a held dig must stay close to the tile build
    const pad = await both(browser, 'pc', async s => {
      const page = s.page;
      await page.evaluate(() => { const d = window.__sandstarDebug; d.teleport(46.5, 78); d.setTool('drill'); });
      await page.waitForTimeout(500);
      const m0 = (await get(page)).mined;
      await page.evaluate(m0 => {
        const t0 = performance.now(), at = window.__padDrill = [];
        const tick = () => { const t = performance.now() - t0, m = window.__sandstarDebug.get().mined - m0; while (at.length < m) at.push(Math.round(t)); if (t < 3200) requestAnimationFrame(tick); };
        requestAnimationFrame(tick);
      }, m0);
      await padHold(s, 0, 1, 3000);
      return { at: await page.evaluate(() => window.__padDrill) };
    });
    const pb = pad.base.at, pm = pad.mesh.at;
    check('tools', 'drill on the pad: the first tile breaks about as fast as in the tile build', pm.length > 0 && pb.length > 0 && pm[0] < pb[0] * 1.5 + 60, `base ${pb[0]} ms, mesh ${pm[0]} ms`);
    check('tools', 'drill on the pad: tiles per 3 s hold stay within a quarter of the tile build', pb.length > 0 && Math.abs(pm.length - pb.length) <= Math.max(2, pb.length * .25), `base ${pb.length} tiles, mesh ${pm.length} tiles`);
    check('tools', 'drill on the pad: no page errors', pad.mesh.problems.length === 0 && pad.base.problems.length === 0, j(pad.mesh.problems.slice(0, 3)));
    const p = r.mesh.pickaxe.brush, d = r.mesh.drill.brush, h = r.mesh.hammer.brush;
    note('tools', 'vertices touched by one dirt bite (brush footprint)', `pickaxe ${p}, drill ${d}, hammer ${h}`);
    check('tools', 'no page errors', r.mesh.problems.length === 0 && r.base.problems.length === 0, j(r.mesh.problems.slice(0, 3)));
  },

  // M7: rewards
  async rewards(browser) {
    const r = await both(browser, 'pc', async (s, label) => {
      const page = s.page, o = {};
      await teleport(page, 58.5, 78);
      const g0 = await get(page);
      for (const x of [59.5, 57.5, 58.5]) { const n = (await get(page)).mined; await holdAt(page, x, 78.5, 2500, async () => (await get(page)).mined > n); }
      // a tile whose centre is out of reach in the tile build stays out of reach
      { const n = (await get(page)).mined, g = await get(page); await holdAt(page, g.x + 2.3, g.y + .5, 900); o.farMined = (await get(page)).mined - n; }
      const g1 = await get(page);
      o.dirt = { mined: g1.mined - g0.mined, edits: g1.edits - g0.edits, dirt: g1.inv.dirt - g0.inv.dirt };
      const ledger = () => page.evaluate(() => (window.__sandstarMesh ? window.__sandstarMesh.ledger() : null));
      o.dirtLedger = await ledger();
      // the nearest ore vein under the entrance area
      const ore = await page.evaluate(() => {
        const d = window.__sandstarDebug, ORES = ['orecoal', 'copper', 'iron'];
        for (let y = 82; y < 140; y++) for (let x = 60; x < 200; x++) { const t = d.tile(x, y); if (ORES.includes(t) && d.tile(x - 1, y) && d.tile(x - 1, y - 1) && !ORES.includes(d.tile(x - 1, y)) && !ORES.includes(d.tile(x - 1, y - 1)) && d.tile(x - 1, y + 1) && !ORES.includes(d.tile(x - 1, y + 1))) return { x, y, t }; }
        return null;
      });
      o.ore = ore;
      await pocket(page, ore.x - 1, ore.y);
      const h0 = await get(page), c0 = await page.evaluate(() => window.__sandstarCharacter.snapshot().character?.totalXp ?? null);
      o.oreMs = await holdAt(page, ore.x + .5, ore.y + .5, 15000, async () => (await get(page)).inv[ore.t] > h0.inv[ore.t]);
      const h1 = await get(page);
      // keep hammering the same spot: whatever rock is left must not pay again
      await holdAt(page, ore.x + .5, ore.y + .5, 1500);
      await holdAt(page, ore.x + .3, ore.y + .7, 1200);
      const h2 = await get(page), c1 = await page.evaluate(() => window.__sandstarCharacter.snapshot().character?.totalXp ?? null);
      o.oreGain = h1.inv[ore.t] - h0.inv[ore.t]; o.oreAgain = h2.inv[ore.t] - h1.inv[ore.t];
      o.oreFinds = j(h1.oreFinds) === j(h0.oreFinds) ? 'same' : j(h1.oreFinds);
      o.tileAfter = await page.evaluate(({ x, y }) => window.__sandstarDebug.tile(x, y), ore);
      o.xp = c0 === null ? null : c1 - c0;
      o.invTotal = Object.values(h2.inv).reduce((a, b) => a + b, 0) - Object.values(g0.inv).reduce((a, b) => a + b, 0);
      o.minedTotal = h2.mined - g0.mined;
      o.ledger = await ledger();
      return o;
    });
    const b = r.base, m = r.mesh;
    // materials are paid one item a collected tile; the ledger also records what was shaved off tiles that still stand
    const dl = m.dirtLedger.accounts.dirt;
    check('rewards', 'three dirt tiles: mined count, edits and dirt paid match the tile build; the removed volume is on record', m.dirt.mined === 3 && b.dirt.mined === 3 && m.dirt.edits === b.dirt.edits && b.dirt.dirt === 3 && dl.r === 64 * 3 + m.dirtLedger.openUnits && m.dirt.dirt === 3 && dl.c === 3, `base ${j(b.dirt)}, mesh ${j(m.dirt)}; ledger: ${dl.r} units of dirt credited = 3 tiles x 64 + ${m.dirtLedger.openUnits} shaved off standing tiles`);
    check('rewards', 'rock beyond the mining reach cannot be dug in either build', m.farMined === 0 && b.farMined === 0, `base +${b.farMined}, mesh +${m.farMined} at 2.3 tiles`);
    check('rewards', 'the same ore tile pays the same ore', j(m.ore) === j(b.ore) && m.oreGain === b.oreGain && m.oreGain >= 1, `${m.ore.t} at X${m.ore.x} Y${m.ore.y}: base +${b.oreGain} in ${b.oreMs} ms, mesh +${m.oreGain} in ${m.oreMs} ms`);
    check('rewards', 'an ore tile pays once: digging on at the same spot adds no ore', m.oreAgain === 0 && m.tileAfter === null, `mesh +${m.oreAgain} after the tile was collected`);
    const acc = Object.values(m.ledger.accounts), credited = acc.reduce((a, v) => a + v.r, 0), paid = acc.reduce((a, v) => a + v.p, 0);
    check('rewards', 'tile build: every collected tile is one inventory item', b.invTotal === b.minedTotal, `mined ${b.minedTotal} / items ${b.invTotal}`);
    check('rewards', 'mesh: every collected tile is on record as one unit and pays one item; the bag holds exactly what the ledger paid (no duplicates, nothing lost)', credited === 64 * m.minedTotal + m.ledger.openUnits && m.invTotal === paid && m.invTotal === m.minedTotal && acc.every(v => v.due === 0 && v.p === v.c + v.x), `mined ${m.minedTotal}; credited ${credited} = 64 x ${m.minedTotal} + ${m.ledger.openUnits} on standing tiles; items ${m.invTotal}, ledger paid ${paid}`);
    if (m.xp !== null) check('rewards', 'ore XP matches the tile build', m.xp >= b.xp && b.xp > 0, `base +${b.xp} xp, mesh +${m.xp} xp (mesh may break extra rock around the vein)`);
    check('rewards', 'no page errors', m.problems.length === 0 && b.problems.length === 0, j(m.problems.slice(0, 3)));
  },

  // M7: save compatibility in every direction
  async save(browser) {
    const play = async (s, ox, key) => {
      const page = s.page;
      await teleport(page, ox + .5, 78);
      for (const [x, y] of [[ox + 1.5, 78.5], [ox + 1.0, 79.0], [ox - .5, 78.5]]) { const n = (await get(page)).mined; await holdAt(page, x, y, 1500, async () => (await get(page)).mined > n); }
      await page.evaluate(() => window.__sandstarDebug.save());
      await page.waitForTimeout(200);
      return page.evaluate(k => localStorage.getItem(k), key);
    };
    const load = async (url, save, key) => {
      const ctx = await lib.open(browser, url, 'pc');
      await ctx.context.addInitScript(({ k, v }) => { if (!sessionStorage.getItem('mesh-qa-fixture')) { localStorage.setItem(k, v); sessionStorage.setItem('mesh-qa-fixture', '1'); } }, { k: key, v: save });
      await ctx.page.reload({ waitUntil: 'load' });
      await ctx.page.waitForFunction(() => !!window.__sandstarTitleP0);
      await lib.continueWorld(ctx.page);
      if ((await ctx.page.evaluate(() => window.__sandstarM1.state().region)) !== 'mine') await lib.enterMine(ctx.page, false);
      await ctx.page.waitForTimeout(600);
      return ctx;
    };
    const probe = (page, ox) => page.evaluate(ox => { const m = window.__sandstarMesh, v = []; if (!m || !m.state().on) return null; for (let y = 77; y <= 81; y += .25) for (let x = ox - 2; x <= ox + 4; x += .25) v.push(Math.round(m.sample(x, y))); return v; }, ox);
    // loading a save adds zero-count inventory keys in every build: compare what is actually held
    const summary = async page => { const g = await get(page); return { mined: g.mined, edits: g.edits, inv: Object.fromEntries(Object.entries(g.inv).filter(e => e[1]).sort()), seed: g.seed }; };

    // 1. a save made by the tile build opens in the mesh build
    const b = await lib.freshMine(browser, baseUrl, 'pc');
    const baseSave = await play(b, 60, BASE_KEY), baseSum = await summary(b.page);
    await b.context.close();
    check('save', 'the tile build writes no mesh field', !('meshMineV1' in JSON.parse(baseSave)), `${baseSave.length} chars`);
    const a = await load(meshUrl, baseSave, BASE_KEY);
    const aSum = await summary(a.page), aMesh = await mesh(a.page);
    check('save', 'old tile save loads in the mesh build with the same progress', j(aSum) === j(baseSum) && aMesh.on, `mined ${aSum.mined}, edits ${aSum.edits}, mesh on ${aMesh.on}${j(aSum) === j(baseSum) ? '' : ' :: ' + j(baseSum) + ' vs ' + j(aSum)}`);
    await teleport(a.page, 60.5, 78);
    const stuck = await a.page.evaluate(() => { const g = window.__sandstarDebug.get(); return window.__sandstarDebug.collides(g.x, g.y); });
    const holes = await a.page.evaluate(() => { const d = window.__sandstarDebug, m = window.__sandstarMesh; let n = 0, open = 0; for (let y = 78; y <= 80; y++) for (let x = 58; x <= 63; x++) if (!d.tile(x, y)) { n++; if (!m.solid(x + .5, y + .5)) open++; } return { n, open }; });
    check('save', 'holes from the old save are open in the mesh and the miner is not stuck', !stuck && holes.n >= 3 && holes.open === holes.n, j(holes));
    check('save', 'no errors loading the old save', a.problems.length === 0, j(a.problems.slice(0, 3)));
    // the copy: saving in the mesh build leaves the official save byte-identical and writes the lab key
    await a.page.evaluate(() => window.__sandstarDebug.save()); await a.page.waitForTimeout(200);
    const copy = await a.page.evaluate(([o, l]) => ({ official: localStorage.getItem(o), lab: localStorage.getItem(l) }), [BASE_KEY, LAB_KEY]);
    check('save', 'the mesh build never writes the official save: it stays byte-identical, the lab key gets the copy', copy.official === baseSave && !!copy.lab && !!JSON.parse(copy.lab).meshMineV1, `official ${copy.official?.length} chars, lab ${copy.lab?.length} chars`);
    await a.context.close();

    // 2. mesh save -> reload in the mesh build
    const m = await lib.freshMine(browser, meshUrl, 'pc');
    const meshSave = await play(m, 60, LAB_KEY), meshSum = await summary(m.page), before = await probe(m.page, 60), st0 = await mesh(m.page);
    await m.context.close();
    const parsed = JSON.parse(meshSave);
    check('save', 'the mesh build saves under its own lab key and adds one field', parsed.meshMineV1 && parsed.meshMineV1.v === 1 && typeof parsed.meshMineV1.o === 'string' && Object.keys(parsed.edits).length === meshSum.edits, `meshMineV1.o ${parsed.meshMineV1?.o?.length} chars of ${meshSave.length}, edits ${Object.keys(parsed.edits).length}`);
    const m2 = await load(meshUrl, meshSave, LAB_KEY);
    const after = await probe(m2.page, 60), st1 = await mesh(m2.page), m2Sum = await summary(m2.page);
    const diff = before && after ? before.filter((v, i) => v !== after[i]).length : -1;
    check('save', 'the dug surface comes back exactly after save and reload', diff === 0 && st1.overrides === st0.overrides && j(m2Sum) === j(meshSum), `${before?.length} sample points, ${diff} differ, overrides ${st0.overrides} -> ${st1.overrides}`);
    check('save', 'no errors reloading the mesh save', m2.problems.length === 0, j(m2.problems.slice(0, 3)));
    await m2.context.close();

    // 3. mesh save -> the tile build (rollback), then back again
    const back = await load(baseUrl, meshSave, BASE_KEY);
    const backSum = await summary(back.page);
    check('save', 'a lab save copied to the official key opens in the tile build with the same progress', j(backSum) === j(meshSum) && back.problems.length === 0, `mined ${backSum.mined}, edits ${backSum.edits}, problems ${j(back.problems.slice(0, 2))}`);
    await teleport(back.page, 62.5, 78);
    const n0 = (await get(back.page)).mined;
    await holdAt(back.page, 63.5, 78.5, 1500, async () => (await get(back.page)).mined > n0);
    await back.page.evaluate(() => window.__sandstarDebug.save()); await back.page.waitForTimeout(200);
    const resaved = await back.page.evaluate(k => localStorage.getItem(k), BASE_KEY), resavedSum = await summary(back.page);
    await back.context.close();
    note('save', 'what the tile build does with the extra field when it saves', 'meshMineV1' in JSON.parse(resaved) ? 'kept as is' : 'dropped');
    const again = await load(meshUrl, resaved, BASE_KEY);
    const againSum = await summary(again.page), againMesh = await mesh(again.page);
    await teleport(again.page, 62.5, 78);
    const agree = await again.page.evaluate(() => { const d = window.__sandstarDebug, m = window.__sandstarMesh; let bad = 0; for (let y = 76; y <= 82; y++) for (let x = 56; x <= 66; x++) { const t = d.tile(x, y); if (!t && m.frac(x, y) >= .5 && m.solid(x + .5, y + .5)) bad++; } const g = d.get(); return { bad, stuck: d.collides(g.x, g.y) }; });
    check('save', 'tiles dug in the tile build after a rollback are open when the save returns to the mesh build', j(againSum) === j(resavedSum) && againMesh.on && agree.bad === 0 && !agree.stuck && again.problems.length === 0, `mined ${againSum.mined}, removed tiles still filled ${agree.bad}, problems ${j(again.problems.slice(0, 2))}`);
    await again.context.close();

    // 4. kill switch with a mesh save
    const off = await load(meshUrl + '?mesh=0', meshSave, LAB_KEY);
    const offSum = await summary(off.page), offMesh = await mesh(off.page);
    await off.page.evaluate(() => window.__sandstarDebug.save()); await off.page.waitForTimeout(200);
    const offSaved = JSON.parse(await off.page.evaluate(k => localStorage.getItem(k), LAB_KEY));
    check('save', '?mesh=0 loads a mesh save as plain tiles and keeps the stored surface untouched', j(offSum) === j(meshSum) && offMesh.on === false && offSaved.meshMineV1?.o === parsed.meshMineV1.o && off.problems.length === 0, `on ${offMesh.on}, field kept ${offSaved.meshMineV1?.o === parsed.meshMineV1.o}`);
    await off.context.close();

    // 5. a damaged mesh field never blocks the tile save
    const broken = JSON.parse(meshSave); broken.meshMineV1 = { v: 1, id: broken.meshMineV1.id, rev: 3, o: 'AAAA????not-a-field' };
    const br = await load(meshUrl, JSON.stringify(broken), LAB_KEY);
    const brSum = await summary(br.page), brMesh = await mesh(br.page);
    check('save', 'a damaged mesh field is ignored and the tile save still loads', j(brSum) === j(meshSum) && brMesh.on && br.problems.length === 0, `overrides ${brMesh.overrides}, problems ${j(br.problems.slice(0, 2))}`);
    await br.context.close();
  },

  // M8: phones
  async mobile(browser) {
    for (const mode of ['m390', 'm844']) {
      const r = await both(browser, mode, async (s, label) => {
        const page = s.page, o = {};
        await teleport(page, 46.5, 78);
        o.hud = await page.evaluate(() => Object.fromEntries(['mineStick', 'mineDirectPad', 'ropeBtn', 'world', 'ropeAutoMove'].map(id => { const e = document.getElementById(id); if (!e) return [id, null]; const r = e.getBoundingClientRect(); return [id, [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height), getComputedStyle(e).display !== 'none' && !e.hidden]]; })));
        const g0 = await get(page);
        const frames = page.evaluate(() => new Promise(res => { let n = 0, worst = 0, last = performance.now(); const t0 = last; const f = () => { const now = performance.now(); worst = Math.max(worst, now - last); last = now; n++; now - t0 < 2600 ? requestAnimationFrame(f) : res({ fps: n / 2.6, worst }); }; requestAnimationFrame(f); }));
        await padHold(s, 0, 1, 1300);
        await padHold(s, .78, .78, 1100);
        o.frames = await frames;
        const g1 = await get(page);
        o.mined = g1.mined - g0.mined; o.moved = { dx: g1.x - g0.x, dy: g1.y - g0.y };
        o.inside = await page.evaluate(() => { const g = window.__sandstarDebug.get(); return window.__sandstarDebug.collides(g.x, g.y); });
        // tap on rock next to the miner: one hit, not a whole tile
        const t0 = await get(page), q = await at(page, t0.x + 1.2, t0.y - .4);
        await page.touchscreen.tap(q.x, q.y); await page.waitForTimeout(300);
        o.tap = { mined: (await get(page)).mined - t0.mined };
        o.mesh = await mesh(page);
        await page.screenshot({ path: path.join(out, `mobile-${mode}-${label}.png`) });
        return o;
      });
      const b = r.base, m = r.mesh;
      check('mobile', `${mode}: HUD layout is identical to the tile build`, j(m.hud) === j(b.hud), j(m.hud));
      check('mobile', `${mode}: the 8-way pad digs down and diagonally`, m.mined >= 3 && m.moved.dy > 1.5 && !m.inside, `base mined ${b.mined} (dy ${b.moved.dy.toFixed(2)}), mesh mined ${m.mined} (dy ${m.moved.dy.toFixed(2)})`);
      check('mobile', `${mode}: pad digging pace stays close to the tile build`, ratio(m.mined, b.mined) >= .6 && ratio(m.mined, b.mined) <= 1.6, `mesh/base ${ratio(m.mined, b.mined).toFixed(2)}`);
      check('mobile', `${mode}: frame rate while digging is not worse than the tile build by more than a quarter`, m.frames.fps >= b.frames.fps * .75, `base ${b.frames.fps.toFixed(1)} fps (worst frame ${b.frames.worst.toFixed(0)} ms), mesh ${m.frames.fps.toFixed(1)} fps (worst ${m.frames.worst.toFixed(0)} ms)`);
      check('mobile', `${mode}: no page errors`, m.problems.length === 0 && b.problems.length === 0, j(m.problems.slice(0, 3)));
    }
  },
};

(async () => {
  const browser = await lib.chromium.launch();
  for (const [name, fn] of Object.entries(SECTIONS)) {
    if (only && !only.includes(name)) continue;
    say(`== ${name}`);
    try { await fn(browser); } catch (e) { check(name, 'section ran to the end', false, String(e && e.stack || e).split('\n').slice(0, 4).join(' | ')); }
  }
  await browser.close();
  const pass = results.filter(r => r.ok === true).length, fail = results.filter(r => r.ok === false).length;
  say(`== ${pass} passed, ${fail} failed`);
  const tag = only ? '-' + only.join('-') : '';
  fs.writeFileSync(path.join(out, `stages${tag}.log`), lines.join('\n') + '\n');
  fs.writeFileSync(path.join(out, `stages${tag}.json`), JSON.stringify({ baseUrl, meshUrl, pass, fail, results }, null, 1));
  process.exitCode = fail ? 1 : 0;
})();
