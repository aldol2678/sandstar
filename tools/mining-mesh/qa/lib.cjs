// Shared Playwright helpers for the mining-mesh QA (local preview only, no deploy).
const { chromium } = require('playwright');
const { newWorld, continueWorld } = require('../../farm-cooking-b/qa/lib.cjs');

const VIEW = { pc: { width: 1280, height: 800 }, m390: { width: 390, height: 844 }, m844: { width: 844, height: 390 } };

// Test-only probe: with { probe: true } the page gets window.__qa.run(source), which evaluates
// inside the game script (the build itself is not changed; the document is patched on the way
// to the test browser). Used for fixed-time digs, cargo, save and rope conditions.
const PROBE_MARK = 'let hasSave=readGame();', PROBE_SRC = 'window.__qa={run:src=>eval(src)};';
async function open(browser, url, mode = 'pc', extra = {}) {
  const mobile = mode !== 'pc', { probe, ...options } = extra;
  const context = await browser.newContext({ viewport: VIEW[mode], isMobile: mobile, hasTouch: mobile, serviceWorkers: 'block', ...options });
  if (probe) await context.route('**/*', async route => {
    if (route.request().resourceType() !== 'document') return route.continue();
    const response = await route.fetch(), body = await response.text();
    if (body.split(PROBE_MARK).length !== 2) throw new Error('probe marker not found exactly once');
    await route.fulfill({ response, body: body.replace(PROBE_MARK, PROBE_SRC + PROBE_MARK) });
  });
  const page = await context.newPage(), problems = [];
  page.setDefaultTimeout(20000);
  page.on('pageerror', e => problems.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) problems.push('console.error: ' + m.text()); });
  await page.goto(url, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => !!window.__sandstarTitleP0, null, { timeout: 60000 });
  return { context, page, problems, mobile };
}

// Town -> mine through the real portal, then stand at the first dig column.
async function enterMine(page, mobile) {
  if (!await page.evaluate(() => window.__sandstarTown25D.move(-15, 11))) throw new Error('town move to the mine portal blocked');
  if (mobile) await page.locator('#town25dAction').tap(); else await page.locator('#town25dAction').click();
  await page.waitForFunction(() => window.__sandstarM1.state().region === 'mine' && !window.__sandstarWorldLoadingM25B.state().busy, null, { timeout: 60000 });
  await page.waitForTimeout(600);
}

async function freshMine(browser, url, mode = 'pc', seed = '12345', extra = {}) {
  const s = await open(browser, url, mode, extra);
  await newWorld(s.page, seed);
  await enterMine(s.page, s.mobile);
  return s;
}

// Screen position of a world point (tile units) inside the page.
async function screenOf(page, x, y) {
  return page.evaluate(([x, y]) => {
    const r = document.getElementById('world').getBoundingClientRect(), d = window.__sandstarDebug;
    const cam = d.camera ? d.camera() : null;
    if (window.__sandstarMesh) { const q = window.__sandstarMesh.toScreen(x, y); return { x: r.left + q.x, y: r.top + q.y }; }
    return cam ? { x: r.left + x * 27 - cam.x, y: r.top + y * 27 - cam.y } : null;
  }, [x, y]);
}

// Evaluate source text inside the game script (needs { probe: true }).
const run = (page, src) => page.evaluate(s => window.__qa.run(s), src);
const state = page => page.evaluate(() => ({ ...window.__sandstarDebug.get(), mesh: window.__sandstarMesh ? window.__sandstarMesh.state() : null }));
const sleep = ms => new Promise(r => setTimeout(r, ms));

module.exports = { chromium, VIEW, open, run, enterMine, freshMine, screenOf, state, sleep, newWorld, continueWorld };
