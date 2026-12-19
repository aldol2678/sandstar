// Before/after capture for the mining mesh: the same save (seed 123456 unless MESH_DEMO_SEED is
// set, standing at X46) and the
// same raw pointer/touch input are replayed on the baseline build and on the --mesh build.
// Usage: node tools/mining-mesh/qa/demo.cjs <baseline-url> <mesh-url> <out-dir>
// Output: <out>/<scene>-{before,after}.webm (+ .json with trim times) and milestone PNG frames;
// the mesh run also saves the first and the last frame with the isolines switched on.
const fs = require('node:fs');
const path = require('node:path');
const { chromium, VIEW, open, enterMine, newWorld, continueWorld } = require('./lib.cjs');

const T = 27, SEED = process.env.MESH_DEMO_SEED || '123456', START = { x: 46.5, y: 78 };

// world point -> page point, valid while the camera rests on the standing player
function toPage(view, player, x, y) {
  return { x: x * T - (player.x * T - view.width * 0.5), y: y * T - (player.y * T - view.height * 0.48) };
}

const SCENES = {
  // tile centre: (47,78), then the tile under the feet (46,78)
  center: { mode: 'pc', async run({ page, hold, shot }) {
    await hold(47.5, 78.5, 500); await shot('a-0.5s');
    await hold(47.5, 78.5, 1000); await shot('b-centre-47');
    await hold(46.5, 78.5, 1500);
  } },
  // the corner shared by four tiles, reached after stepping one tile down
  corner: { mode: 'pc', async run({ page, hold, shot }) {
    await hold(46.5, 78.5, 1500); await shot('a-step-down');
    await hold(47.0, 79.0, 700); await shot('b-corner-0.7s');
    await hold(47.0, 79.0, 1600);
  } },
  // the border between two tiles (X46|X47), then the protected column border (X45|X46),
  // then the chunk line at X48
  boundary: { mode: 'pc', async run({ page, hold, shot }) {
    await hold(47.0, 78.5, 1500); await shot('a-border-46-47');
    await hold(46.0, 78.55, 1600); await shot('b-protected-45-46');
    await hold(48.0, 78.45, 1500);
  } },
  // one stroke dragged diagonally down through the rock and back, without lifting
  drag: { mode: 'pc', async run({ page, at, shot }) {
    const from = await at(46.8, 78.1), to = await at(47.65, 79.05);
    await page.mouse.move(from.x, from.y); await page.waitForTimeout(200); await page.mouse.down();
    for (let i = 1; i <= 40; i++) { await page.mouse.move(from.x + (to.x - from.x) * i / 40, from.y + (to.y - from.y) * i / 40); await page.waitForTimeout(55); }
    await shot('a-down');
    for (let i = 39; i >= 0; i--) { await page.mouse.move(from.x + (to.x - from.x) * i / 40, from.y + (to.y - from.y) * i / 40); await page.waitForTimeout(40); }
    await page.waitForTimeout(250); await page.mouse.up();
  } },
  // phone: the 8-way mining pad, down then down-right
  dpad: { mode: 'm390', async run({ page, context, shot }) {
    const cdp = await context.newCDPSession(page);
    const pad = await page.locator('#mineDirectPad').boundingBox();
    const c = { x: pad.x + pad.width / 2, y: pad.y + pad.height / 2 };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [c] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: c.x, y: c.y + 28 }] });
    await page.waitForTimeout(500); await shot('a-down-0.5s'); await page.waitForTimeout(700); await shot('b-down-1.2s');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: c.x + 22, y: c.y + 22 }] });
    await page.waitForTimeout(1500);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } },
};

async function makeSave(browser, url, file) {
  const s = await open(browser, url, 'pc');
  await newWorld(s.page, SEED); await enterMine(s.page, false);
  await s.page.evaluate(([x, y]) => { window.__sandstarDebug.teleport(x, y); }, [START.x, START.y]);
  await s.page.waitForTimeout(800);
  await s.page.evaluate(() => window.__sandstarCharacter.save());
  const storage = await s.context.storageState(); await s.context.close();
  fs.writeFileSync(file, JSON.stringify(storage));
  return storage;
}

async function capture(browser, url, storage, name, label, out) {
  const scene = SCENES[name], view = VIEW[scene.mode], mobile = scene.mode !== 'pc';
  const origin = new URL(url).origin;
  const state = { cookies: [], origins: storage.origins.map(o => ({ ...o, origin })) };
  const created = Date.now();
  const context = await browser.newContext({ viewport: view, isMobile: mobile, hasTouch: mobile, serviceWorkers: 'block', storageState: state, recordVideo: { dir: out, size: view } });
  const page = await context.newPage(), problems = [];
  page.on('pageerror', e => problems.push(e.message));
  await page.goto(url, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => !!window.__sandstarTitleP0, null, { timeout: 60000 });
  await continueWorld(page);
  await page.waitForFunction(() => window.__sandstarM1.state().region === 'mine' && !window.__sandstarWorldLoadingM25B.state().busy, null, { timeout: 60000 });
  await page.evaluate(([x, y]) => window.__sandstarDebug.teleport(x, y), [START.x, START.y]);
  await page.waitForTimeout(1800);
  const box = await page.locator('#world').boundingBox();
  // world point -> page point; waits for the camera to rest on the player first
  const at = async (x, y) => {
    await page.waitForTimeout(900);
    const player = await page.evaluate(() => { const g = window.__sandstarDebug.get(); return { x: g.x, y: g.y }; });
    const q = toPage({ width: box.width, height: box.height }, player, x, y); return { x: box.x + q.x, y: box.y + q.y };
  };
  const hold = async (x, y, ms) => { const q = await at(x, y); await page.mouse.move(q.x, q.y); await page.waitForTimeout(150); await page.mouse.down(); await page.waitForTimeout(ms); await page.mouse.up(); };
  const player = await page.evaluate(() => { const g = window.__sandstarDebug.get(); return { x: g.x, y: g.y }; });
  let n = 0;
  const shot = async tag => { await page.screenshot({ path: path.join(out, `${name}-${label}-${++n}-${tag}.png`) }); };
  const wire = async tag => { if (label !== 'after') return; await page.evaluate(() => window.__sandstarMesh.wire(true)); await page.waitForTimeout(200); await page.screenshot({ path: path.join(out, `${name}-${label}-${tag}-isolines.png`) }); await page.evaluate(() => window.__sandstarMesh.wire(false)); await page.waitForTimeout(100); };
  await page.screenshot({ path: path.join(out, `${name}-${label}-start.png`) });
  await wire('start');
  const begin = Date.now() - created;
  await scene.run({ page, context, at, hold, shot });
  await page.waitForTimeout(700);
  const end = Date.now() - created;
  await page.screenshot({ path: path.join(out, `${name}-${label}-end.png`) });
  await wire('end');
  const result = await page.evaluate(() => { const g = window.__sandstarDebug.get(); return { x: g.x, y: g.y, mined: g.mined, edits: g.edits, inv: g.inv, seed: g.seed, mesh: window.__sandstarMesh ? window.__sandstarMesh.state() : null }; });
  const video = page.video();
  await context.close();
  const file = path.join(out, `${name}-${label}.webm`);
  fs.renameSync(await video.path(), file);
  const meta = { scene: name, label, url, view, begin, end, player, result, problems };
  fs.writeFileSync(path.join(out, `${name}-${label}.json`), JSON.stringify(meta, null, 1));
  console.log(JSON.stringify({ scene: name, label, seconds: ((end - begin) / 1000).toFixed(1), mined: result.mined, edits: result.edits, overrides: result.mesh?.overrides ?? null, problems }));
  return meta;
}

(async () => {
  const [baseUrl, meshUrl, out] = process.argv.slice(2);
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  try {
    const storage = await makeSave(browser, baseUrl, path.join(out, 'seed-save.json'));
    const only = process.env.MESH_DEMO_SCENES ? process.env.MESH_DEMO_SCENES.split(',') : Object.keys(SCENES);
    for (const name of only) {
      await capture(browser, baseUrl, storage, name, 'before', out);
      await capture(browser, meshUrl, storage, name, 'after', out);
    }
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
