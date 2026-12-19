// Re-review checks for the continuous mine terrain (seed 123456, X46 as the reference spot).
//   node tools/mining-mesh/qa/review.cjs <baseline-url> <mesh-url> <outdir> [sections] [previous-mesh-url]
// Sections: strata, fog, dig, heat, pad, rope, save, cargo, ledger, mobile, perf. Local preview only.
// The checks that need the game's own state use the test-only probe of lib.cjs (the build is
// not changed); every "real controls" step goes through mouse, keyboard or touch events.
const fs = require('fs');
const path = require('path');
const lib = require('./lib.cjs');

const [baseUrl, meshUrl, out] = [process.argv[2], process.argv[3], process.argv[4] || '.'];
const only = process.argv[5] && process.argv[5] !== 'all' ? process.argv[5].split(',') : null;
const prevUrl = process.argv[6] || null;
const SEED = '123456', OFFICIAL_KEY = 'sandstar-p1-world-v1:official-m25d', LAB_KEY = 'sandstar-p1-world-v1:mesh-lab-v1';
fs.mkdirSync(out, { recursive: true });
const lines = [], results = [];
const say = s => { lines.push(s); console.log(s); };
const check = (section, name, ok, detail = '') => { results.push({ section, name, ok: !!ok, detail }); say(`${ok ? 'PASS' : 'FAIL'} [${section}] ${name}${detail ? ' — ' + detail : ''}`); };
const note = (section, name, detail) => { results.push({ section, name, ok: null, detail }); say(`INFO [${section}] ${name} — ${detail}`); };
const j = v => JSON.stringify(v);
const r2 = v => Math.round(v * 100) / 100;

const get = page => page.evaluate(() => window.__sandstarDebug.get());
const mesh = page => page.evaluate(() => (window.__sandstarMesh ? window.__sandstarMesh.state() : null));
const teleport = async (page, x, y, settle = 1100) => { await page.evaluate(([x, y]) => window.__sandstarDebug.teleport(x, y), [x, y]); await page.waitForTimeout(settle); };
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
const padCentre = async page => { const pad = await page.locator('#mineDirectPad').boundingBox(); return { x: pad.x + pad.width / 2, y: pad.y + pad.height / 2, w: pad.width, h: pad.height }; };
const fresh = (browser, url, mode) => lib.freshMine(browser, url, mode, SEED, { probe: true });
const both = async (browser, mode, fn) => {
  const r = {};
  for (const [label, url] of [['base', baseUrl], ['mesh', meshUrl]]) {
    const s = await fresh(browser, url, mode);
    try { r[label] = await fn(s, label); r[label].problems = s.problems.slice(); } finally { await s.context.close(); }
  }
  return r;
};
// in-page helpers shared by the probe snippets
const CUT = `const cut=(x,y,n=1)=>{meshStroke=null;for(let i=0;i<n;i++)meshApply({x,y,source:'pointer',dx:0,dy:1},1/60)};`;
// a 3-wide shaft cut with tile rules; the surface is rebuilt from the tiles so its walls are plain
const REBUILD = `meshSeedBound=null;meshOn();`;
const SHAFT = `p.x=50.5;for(let y=78;y<87;y++)for(let x=49;x<=51;x++)setTile(x,y,null);${REBUILD}p.y=86.3;p.vx=0;p.vy=0;releaseRope();`;

const SECTIONS = {
  // Request 2: strata in world coordinates, no repeated square border of natural rock
  async strata(browser) {
    // A repeated square shows up as a picture that correlates with itself one tile (27 px) further
    // on, and as tiles whose pixels are identical. Natural rock only, before any digging.
    const GRID = `(()=>{const sc=cv.width/viewW,W=cv.width,d=ctx.getImageData(0,0,cv.width,cv.height).data;
      const lum=(x,y)=>{const o=(Math.round(y*sc)*W+Math.round(x*sc))*4;return d[o]*.3+d[o+1]*.59+d[o+2]*.11};
      const natural=(x,y)=>{const t=tile(x,y);return !!t&&t!=='bedrock'&&stationGeneratedTile(x,y)===undefined};
      const out={};
      for(const [name,tx0,tx1,ty0,ty1] of [['x46',46,54,80,83],['x58',58,70,80,83]]){
       let all=true;for(let ty=ty0-1;ty<=ty1&&all;ty++)for(let tx=tx0;tx<tx1&&all;tx++)if(!natural(tx,ty))all=false;
       const x0=Math.round(tx0*T-camera.x),x1=Math.round(tx1*T-camera.x),y0=Math.round(ty0*T-camera.y),y1=Math.round(ty1*T-camera.y);
       let mean=0,n=0;for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){mean+=lum(x,y);n++;}mean/=n;
       const ac=(dx,dy)=>{let a=0,v=0;for(let y=y0;y<y1-dy;y++)for(let x=x0;x<x1-dx;x++){const q=lum(x,y)-mean;a+=q*(lum(x+dx,y+dy)-mean);v+=q*q;}return a/v};
       const blocks=[];for(let ty=ty0;ty<ty1;ty++)for(let tx=tx0;tx<tx1;tx++){const sx=Math.round(tx*T-camera.x),sy=Math.round(ty*T-camera.y);let s='';for(let m=0;m<27;m+=2)for(let k=0;k<27;k+=2)s+=String.fromCharCode(33+Math.round(lum(sx+k,sy+m)/4));blocks.push(s);}
       let same=0,pairs=0;for(let i=0;i<blocks.length;i++)for(let k=i+1;k<blocks.length;k++){pairs++;if(blocks[i]===blocks[k])same++;}
       out[name]={natural:all,tiles:blocks.length,across:Math.max(ac(26,0),ac(27,0),ac(28,0)),down:Math.max(ac(0,26),ac(0,27),ac(0,28)),same,pairs};
      }
      return out})()`;
    const r = await both(browser, 'pc', async (s, label) => {
      const page = s.page, o = {};
      await teleport(page, 46.5, 78, 1800);
      await page.screenshot({ path: path.join(out, `first-pc-${label}.png`) });
      const a = await lib.run(page, GRID);
      await teleport(page, 66.5, 78, 1800);
      const b = await lib.run(page, GRID);
      o.grid = { x46: a.x46, x58: b.x58 };
      o.state = await get(page); o.mesh = await mesh(page);
      return o;
    });
    for (const k of ['x46', 'x58']) {
      const b = r.base.grid[k], m = r.mesh.grid[k];
      check('strata', `natural rock ${k}: the picture no longer repeats with the tile period`, m.natural && m.across < .1 && m.down < .1 && b.across > .2 && b.down > .2,
        `self-similarity one tile further on (0 = none, 1 = identical) — tile build ${r2(b.across)} across / ${r2(b.down)} down, mesh ${r2(m.across)} across / ${r2(m.down)} down; ${m.tiles} tiles`);
      check('strata', `natural rock ${k}: no two tiles on screen show the same square`, m.same === 0 && b.same > 0, `identical tile pairs — tile build ${b.same} of ${b.pairs}, mesh ${m.same} of ${m.pairs}`);
    }
    // the same world point gets the same texel whatever chunk picture paints it, and the strata do not repeat tile by tile
    const s = await fresh(browser, meshUrl, 'pc');
    try {
      const rep = await lib.run(s.page, `(()=>{let same=0,n=0,rowSame=0,rows=0;
        for(let gy=80*16;gy<84*16;gy++){let all=true;for(let gx=58*16;gx<70*16;gx++){n++;const a=meshRockTexel('dirt',gx,gy),b=meshRockTexel('dirt',gx+16,gy);if(a===b)same++;else all=false;}rows++;if(all)rowSame++;}
        let tileRepeat=0,tiles=0;
        for(let ty=80;ty<84;ty++)for(let tx=58;tx<69;tx++){tiles++;let eq=true;for(let v=0;v<16&&eq;v++)for(let u=0;u<16&&eq;u++)if(meshRockTexel('dirt',tx*16+u,ty*16+v)!==meshRockTexel('dirt',tx*16+16+u,ty*16+v))eq=false;if(eq)tileRepeat++;}
        return {tiles,tileRepeat,share:same/n}})()`);
      check('strata', 'no tile picture is repeated: neighbouring tiles never get the same 16x16 texels', rep.tileRepeat === 0, `${rep.tileRepeat} of ${rep.tiles} neighbour pairs identical (a repeated tile picture gives ${rep.tiles} of ${rep.tiles})`);
      // chunk borders: the picture left and right of the X48 and Y80 chunk lines comes from one world function
      const seam = await lib.run(s.page, `(()=>{const CH=meshCore.CH;return {CH,x48:48%CH===0,y80:80%CH===0}})()`);
      note('strata', 'chunk size', `${seam.CH} tiles a chunk picture; X48 on a chunk line ${seam.x48}, Y80 on a chunk line ${seam.y80}`);
      await teleport(s.page, 46.5, 78, 1500);
      await s.page.evaluate(() => window.__sandstarMesh.wire(true)); await s.page.waitForTimeout(250);
      await s.page.screenshot({ path: path.join(out, 'first-pc-mesh-isolines.png') });
      await s.page.evaluate(() => window.__sandstarMesh.wire(false));
      check('strata', 'fixed and protected tiles keep their straight tile art', await lib.run(s.page, `[38,45,54,56].every(x=>{for(let y=78;y<82;y++){if(stationGeneratedTile(x,y)!==undefined&&meshCarvable(x,y,tile(x,y)))return false}return true})`), 'X38–45 and X54–56 are not part of the mesh');
      check('strata', 'no page errors', s.problems.length === 0 && r.base.problems.length === 0 && r.mesh.problems.length === 0, j(s.problems.slice(0, 3)));
    } finally { await s.context.close(); }
    for (const mode of ['m390']) {
      for (const [label, url] of [['base', baseUrl], ['mesh', meshUrl]]) {
        const p = await fresh(browser, url, mode);
        try { await teleport(p.page, 46.5, 78, 1800); await p.page.screenshot({ path: path.join(out, `first-${mode}-${label}.png`) }); } finally { await p.context.close(); }
      }
    }
  },

  // Request 2: fog without the grid, exploration rule untouched
  async fog(browser) {
    const SPOT = `(()=>{for(let y=100;y<130;y++)for(let x=110;x<150;x++){let ok=true;for(let a=-2;a<=2&&ok;a++)for(let b=-3;b<=2&&ok;b++)if(!tile(x+a,y+b))ok=false;if(ok)return {x,y};}return null})()`;
    const r = await both(browser, 'm390', async (s, label) => {
      const page = s.page, o = {};
      const spot = await lib.run(page, SPOT); o.spot = spot;
      await page.evaluate(([x, y]) => { const d = window.__sandstarDebug; d.teleport(x + .5, y + .98); d.mine(x, y); d.mine(x, y - 1); }, [spot.x, spot.y]);
      await page.waitForTimeout(2500);
      await page.screenshot({ path: path.join(out, `fog-deep-${label}.png`) });
      o.rule = await lib.run(page, `(()=>{updateVisionCache(true);let explored=0,solidBits=0;for(let y=0;y<WH;y++)for(let x=0;x<WW;x++){if(isExplored(x,y)){explored++;if(bitRead(visionSolidBits,x,y))solidBits++;}}
        return {cx:visionCache.cx,cy:visionCache.cy,radius:visionCache.radius,active:visionCache.active,visible:[...visionCache.visible].sort((a,b)=>a-b).join(','),explored,solidBits,fade:visionFade()}})()`);
      if (label === 'mesh') o.cover = await lib.run(page, `(()=>{const g=meshFogCanvas.getContext('2d'),w=meshFogCanvas.width,h=meshFogCanvas.height,d=g.getImageData(0,0,w,h).data;
        const alpha=(sx,sy)=>sx<0||sy<0||sx>=w||sy>=h?null:d[(Math.floor(sy)*w+Math.floor(sx))*4+3];
        let hidden=0,points=0,leak=0,minA=255,centre=alpha((visionCache.cx+.5)*T-camera.x,(visionCache.cy+.5)*T-camera.y);
        for(let y=Math.floor(camera.y/T);y<=Math.floor((camera.y+viewH)/T);y++)for(let x=Math.floor(camera.x/T);x<=Math.floor((camera.x+viewW)/T);x++){
         if(visionCache.visible.has(y*WW+x))continue;hidden++;
         for(const [u,v] of [[.5,.5],[.04,.04],[.96,.04],[.04,.96],[.96,.96],[.5,.04],[.5,.96],[.04,.5],[.96,.5]]){const a=alpha((x+u)*T-camera.x,(y+v)*T-camera.y);if(a===null)continue;points++;if(a<minA)minA=a;if(a<255)leak++;}
        }
        return {hidden,points,leak,minA,centre}})()`);
      return o;
    });
    const b = r.base, m = r.mesh;
    check('fog', 'the sight rule is untouched: same visible cells, same explored cells as the tile build', j(b.rule) === j(m.rule) && m.rule.active, `X${m.spot.x} Y${m.spot.y}: radius ${m.rule.radius}, ${m.rule.visible.split(',').length} visible cells, ${m.rule.explored} explored, fade ${r2(m.rule.fade)}`);
    check('fog', 'every cell the rule hides stays fully covered (no colour can show through the soft edge)', m.cover.hidden > 50 && m.cover.leak === 0 && m.cover.minA === 255, `${m.cover.hidden} hidden cells on screen, ${m.cover.points} sample points, ${m.cover.leak} below full cover; opening at the miner alpha ${m.cover.centre}`);
    check('fog', 'the opening is clear at the miner', m.cover.centre === 0, `alpha ${m.cover.centre}`);
    check('fog', 'no page errors', b.problems.length === 0 && m.problems.length === 0, j(m.problems.slice(0, 3)));
  },

  // M3: touch magnifier, three crack stages, debris
  async dig(browser) {
    const s = await fresh(browser, meshUrl, 'm390');
    try {
      const page = s.page;
      await teleport(page, 60.5, 78);
      await lib.run(page, `(()=>{setTile(61,78,'stone');window.__dig={loupe:0,debris:0,stages:[]};
        const l=meshDrawLoupe,b=burstMiningPixels;
        meshDrawLoupe=function(x,y){if(meshPtr&&meshPtr.touch&&holdTarget&&viewW>=320&&viewH>=310)window.__dig.loupe++;return l(x,y)};
        burstMiningPixels=function(x,y,t,k){window.__dig.debris++;return b(x,y,t,k)};
        const f=()=>{const c=meshCrack.stage,a=window.__dig.stages;if(performance.now()-meshCrack.at<400&&a[a.length-1]!==c)a.push(c);requestAnimationFrame(f)};requestAnimationFrame(f);return true})()`);
      await page.waitForTimeout(400);
      const q = await at(page, 61.5, 78.5), cdp = await s.context.newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: q.x, y: q.y }] });
      await page.waitForTimeout(900);
      await page.screenshot({ path: path.join(out, 'dig-touch-magnifier.png') });
      await page.waitForFunction(() => !window.__sandstarDebug.tile(61, 78), null, { timeout: 15000 }).catch(() => {});
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForTimeout(300);
      const d = await page.evaluate(() => window.__dig), broke = await page.evaluate(() => !window.__sandstarDebug.tile(61, 78));
      const seq = d.stages.filter(v => v > 0), firsts = [1, 2, 3].map(v => seq.indexOf(v));
      check('dig', 'touch hold shows the magnifier beside the finger', d.loupe > 10, `${d.loupe} frames drawn while the finger was down`);
      check('dig', 'cracks go through stages 1, 2, 3 in order before the stone breaks', broke && firsts.every(v => v >= 0) && firsts[0] < firsts[1] && firsts[1] < firsts[2], `stage changes ${j(d.stages.slice(0, 14))}`);
      check('dig', 'debris flies while the rock is being cut', d.debris > 3, `${d.debris} bursts`);
      check('dig', 'no page errors', s.problems.length === 0, j(s.problems.slice(0, 3)));
    } finally { await s.context.close(); }
  },

  // Request 3: drill spin and heat against effective contact time
  async heat(browser) {
    const HOOK = `(()=>{window.__heat={on:false,t0:0,work:0,idle:0,log:[]};const w=p16DrillWork,i=p16DrillIdle,h=window.__heat;
      p16DrillWork=function(dt,dir){const r=w(dt,dir);if(h.on){h.work+=dt;h.log.push([performance.now()-h.t0,h.work,h.idle,p16DrillMotion.spin,p16DrillMotion.heat,1,game.mined]);}return r};
      p16DrillIdle=function(dt){const r=i(dt);if(h.on){h.idle+=dt;h.log.push([performance.now()-h.t0,h.work,h.idle,p16DrillMotion.spin,p16DrillMotion.heat,0,game.mined]);}return r};
      const rule=P16_DRILL_MOTORS[p16DrillRank()];return {ramp:rule.ramp,heatGain:rule.heatGain*p16a2BitHeatGain(),speed:rule.speed}})()`;
    const START = `(()=>{const h=window.__heat;p16DrillMotion.spin=0;p16DrillMotion.heat=0;p16DrillMotion.overheated=false;h.work=0;h.idle=0;h.log=[];h.t0=performance.now();h.on=true})()`;
    const digest = log => {
      let dHeat = 0, dSpin = 0, dWorkH = 0, dWorkS = 0;
      for (let k = 1; k < log.length; k++) { const a = log[k - 1], b = log[k]; if (!b[5]) continue; const dw = b[1] - a[1]; if (dw <= 0) continue;
        if (a[4] < 99 && b[4] < 99) { dHeat += b[4] - a[4]; dWorkH += dw; }
        if (b[3] < .999 && b[3] > a[3]) { dSpin += b[3] - a[3]; dWorkS += dw; } }
      const first = log.find(e => e[3] > .2 && e[4] > 0), atWork = w => log.find(e => e[1] >= w), last = log[log.length - 1];
      return { heatPerContactS: dHeat / dWorkH, spinPerContactS: dSpin / dWorkS, spin20: first ? { input: first[0] / 1000, contact: first[1], idle: first[2] } : null,
        at05: atWork(.5) ? { input: atWork(.5)[0] / 1000, heat: atWork(.5)[4], spin: atWork(.5)[3], idle: atWork(.5)[2] } : null,
        at10: atWork(1) ? { input: atWork(1)[0] / 1000, heat: atWork(1)[4], spin: atWork(1)[3], idle: atWork(1)[2] } : null,
        total: last ? { input: last[0] / 1000, contact: last[1], idle: last[2], heat: last[4], spin: last[3], tiles: last[6] - log[0][6] } : null };
    };
    const r = await both(browser, 'pc', async (s, label) => {
      const page = s.page, o = {};
      await page.evaluate(() => window.__sandstarDebug.setTool('drill'));
      o.rule = await lib.run(page, HOOK);
      // a) direction pad, straight down, 3 s
      await teleport(page, 46.5, 78);
      const c = await padCentre(page);
      await page.mouse.move(c.x, c.y + c.h * .3); await lib.run(page, START); await page.mouse.down(); await page.waitForTimeout(3000); await page.mouse.up();
      await lib.run(page, 'window.__heat.on=false'); o.pad = digest(await page.evaluate(() => window.__heat.log));
      await page.waitForTimeout(4500); // cool down
      // b) direction pad, sideways through stone, 3 s
      const spot = await page.evaluate(() => { const d = window.__sandstarDebug; for (let y = 90; y < 130; y++) for (let x = 100; x < 140; x++) if ([[0, 0], [1, 0], [0, -1], [1, -1], [0, 1], [1, 1], [2, 0], [3, 0]].every(([a, b]) => d.tile(x + a, y + b) === 'stone')) return { x, y }; return null; });
      await page.evaluate(([x, y]) => { const d = window.__sandstarDebug; d.teleport(x + .5, y + .98); d.mine(x, y); d.mine(x, y - 1); }, [spot.x, spot.y]);
      await page.waitForTimeout(1300);
      await page.mouse.move(c.x + c.w * .3, c.y); await page.waitForTimeout(150); await lib.run(page, START); await page.mouse.down(); await page.waitForTimeout(3000); await page.mouse.up();
      await lib.run(page, 'window.__heat.on=false'); o.side = digest(await page.evaluate(() => window.__heat.log));
      return o;
    });
    const b = r.base, m = r.mesh, f = v => v === null || v === undefined ? 'n/a' : (typeof v === 'number' ? r2(v) : j(Object.fromEntries(Object.entries(v).map(([k, x]) => [k, r2(x)]))));
    check('heat', 'the drill rule itself is the same in both builds', j(b.rule) === j(m.rule), j(m.rule));
    for (const k of ['pad', 'side']) {
      const x = b[k], y = m[k];
      check('heat', `${k}: heat per second of bit contact is the same as in the tile build`, Math.abs(y.heatPerContactS - x.heatPerContactS) <= x.heatPerContactS * .03 && Math.abs(y.heatPerContactS - m.rule.heatGain) <= m.rule.heatGain * .03, `tile build ${r2(x.heatPerContactS)}/s, mesh ${r2(y.heatPerContactS)}/s, rule ${r2(m.rule.heatGain)}/s`);
      check('heat', `${k}: spin-up per second of bit contact is the same as in the tile build`, Math.abs(y.spinPerContactS - x.spinPerContactS) <= x.spinPerContactS * .03, `tile build ${r2(x.spinPerContactS)}/s, mesh ${r2(y.spinPerContactS)}/s, rule ${r2(1 / m.rule.ramp)}/s`);
      note('heat', `${k}: when spin passes 20% with heat above 0 (input time / contact time / idle time, seconds)`, `tile build ${f(x.spin20)}, mesh ${f(y.spin20)}`);
      note('heat', `${k}: state at 0.5 s and 1.0 s of contact`, `tile build ${f(x.at05)} · ${f(x.at10)}; mesh ${f(y.at05)} · ${f(y.at10)}`);
      note('heat', `${k}: 3 s of input splits into contact and idle, and where heat and spin end`, `tile build ${f(x.total)}, mesh ${f(y.total)}`);
    }
    // decision 1: on the pad, straight down, the bit rests as much as it does in the tile build
    const share = t => t.contact / (t.contact + t.idle), bp = b.pad.total, mp = m.pad.total;
    check('heat', 'pad down: the share of the input time the bit is on rock matches the tile build', Math.abs(share(mp) - share(bp)) <= .05, `tile build ${r2(share(bp) * 100)}% (contact ${r2(bp.contact)} s, idle ${r2(bp.idle)} s), mesh ${r2(share(mp) * 100)}% (contact ${r2(mp.contact)} s, idle ${r2(mp.idle)} s)`);
    check('heat', 'pad down: heat after 3 s of input is at the tile-build level', Math.abs(mp.heat - bp.heat) <= 4, `tile build ${r2(bp.heat)}, mesh ${r2(mp.heat)}`);
    check('heat', 'pad down: the same number of tiles is dug in those 3 s', Math.abs(mp.tiles - bp.tiles) <= 1, `tile build ${bp.tiles} tiles, mesh ${mp.tiles} tiles`);
    check('heat', 'pad sideways from a standing spot: the drill takes as many tiles as in the tile build and ends cold', m.side.total.tiles === b.side.total.tiles && m.side.total.heat === 0 && b.side.total.heat === 0, `tile build ${b.side.total.tiles} tile(s) (contact ${r2(b.side.total.contact)} s), mesh ${m.side.total.tiles} tile(s) (contact ${r2(m.side.total.contact)} s)`);
    check('heat', 'no page errors', b.problems.length === 0 && m.problems.length === 0, j(m.problems.slice(0, 3)));
  },

  // Request 4: rope — contact support, body path and cable tested apart, then real controls
  async rope(browser) {
    const s = await fresh(browser, meshUrl, 'pc');
    try {
      const page = s.page;
      // 1. the reviewer's probe: cut at the contact until no rock is left in the contact disc
      const a = await lib.run(page, `(()=>{${SHAFT}${CUT}const a=findRopeAnchor();if(!a)return null;
        const x=Math.max(a.x+.09,Math.min(a.x+.91,a.faceX)),y=Math.max(a.y+.09,Math.min(a.y+.91,a.faceY));
        p.y=a.y+2.9;rope={active:true,anchor:a,targetY:a.targetY,attached:false,mode:'vertical',originY:p.y,surfaceExitPlan:a.surfaceExitPlan||null};
        const before=meshRopeSupport(a);let n=0;for(;n<600&&meshRopeSupport(a).hits>0;n++)cut(x,y,1);
        const mid={support:meshRopeSupport(a),frac:meshCore.tileFrac(a.x,a.y),tile:tile(a.x,a.y),active:rope.active};
        $('toast').textContent='';updatePhysics(.016);
        return {anchor:{x:a.x,y:a.y,faceX:a.faceX,faceY:a.faceY},cutAt:[x,y],before,cuts:n,mid,after:rope.active,toast:$('toast').textContent}})()`);
      check('rope', 'an anchor is found in the 3-wide test shaft', !!a, a ? `tile X${a.anchor.x} Y${a.anchor.y}, contact (${r2(a.anchor.faceX)}, ${r2(a.anchor.faceY)}), rock in the contact disc ${a.before.hits}/${a.before.n}` : 'none');
      if (a) check('rope', 'contact rock gone (0 of 113 samples) -> the rope lets go on the next physics tick', a.mid.support.hits === 0 && a.mid.active === true && a.after === false && /로프가 풀렸어요/.test(a.toast), `${a.cuts} cuts at (${r2(a.cutAt[0])}, ${r2(a.cutAt[1])}); before the tick: support ${a.mid.support.hits}/${a.mid.support.n}, anchor tile ${a.mid.tile || 'gone'} ${r2(a.mid.frac * 100)}% left, rope on ${a.mid.active}; after one tick: rope on ${a.after}; notice "${a.toast}"`);
      // 2. rock removed elsewhere in the anchor tile: the rope holds while the contact has rock
      const h = await lib.run(page, `(()=>{${SHAFT}${CUT}const a=findRopeAnchor();if(!a)return null;
        p.y=a.y+2.9;rope={active:true,anchor:a,targetY:a.targetY,attached:false,mode:'vertical',originY:p.y,surfaceExitPlan:null};
        const fx=a.x+.5-(a.faceX-(a.x+.5))*.8,fy=a.y+.5-(a.faceY-(a.y+.5))*.8,x=Math.max(a.x+.12,Math.min(a.x+.88,fx)),y=Math.max(a.y+.12,Math.min(a.y+.88,fy));
        const f0=meshCore.tileFrac(a.x,a.y);let n=0;for(;n<400&&meshCore.tileFrac(a.x,a.y)>.72&&tile(a.x,a.y);n++)cut(x,y,1);
        let held=0;for(let i=0;i<60;i++){updatePhysics(.016);if(rope.active)held++;}
        return {cutAt:[x,y],cuts:n,f0,f1:meshCore.tileFrac(a.x,a.y),tile:tile(a.x,a.y),support:meshRopeSupport(a),held,active:rope.active}})()`);
      check('rope', 'part of the anchor rock removed away from the contact -> the rope holds', !!h && h.active && h.held === 60 && h.support.hits > 0 && h.f1 < h.f0, h ? `cut at (${r2(h.cutAt[0])}, ${r2(h.cutAt[1])}), anchor tile ${r2(h.f0 * 100)}% -> ${r2(h.f1 * 100)}%, contact rock ${h.support.hits}/${h.support.n}, held ${h.held}/60 ticks` : 'no anchor');
      // 3. body path and cable are separate conditions
      const sep = await lib.run(page, `(()=>{${SHAFT}const open=findRopeAnchor();if(!open)return null;
        const line=a=>{let hit=0;const sx=p.x,sy=p.y-PLAYER_CENTER_FROM_FEET;for(let i=1;i<190;i++){const f=i/200;if(meshSolidPoint(sx+(a.faceX-sx)*f,sy+(a.faceY-sy)*f))hit++;}return hit};
        const o={open:{x:open.x,y:open.y,path:meshRopePath(p.x,p.y,open.targetY).ok,sight:meshRopeSight(open.faceX,open.faceY),line:line(open)}};
        // rock in the cable's way only (left of the body column)
        setTile(49,82,'stone');${REBUILD}
        const c=findRopeAnchor();
        o.cable={path:meshRopePath(p.x,p.y,open.targetY).ok,sightOld:meshRopeSight(open.faceX,open.faceY),lineOld:line(open),next:c?{x:c.x,y:c.y,sight:meshRopeSight(c.faceX,c.faceY),line:line(c),path:meshRopePath(p.x,p.y,c.targetY).ok}:null};
        setTile(49,82,null);${REBUILD}
        // rock in the body's way only (the middle column), the old cable stays free
        setTile(50,81,'stone');${REBUILD}
        const b=findRopeAnchor();
        o.body={path:meshRopePath(p.x,p.y,open.targetY),sightOld:meshRopeSight(open.faceX,open.faceY),next:b?{x:b.x,y:b.y,targetY:b.targetY,path:meshRopePath(p.x,p.y,b.targetY).ok,sight:meshRopeSight(b.faceX,b.faceY)}:null};
        setTile(50,81,null);${REBUILD}
        return o})()`);
      if (!sep) check('rope', 'body path / cable probe', false, 'no anchor in the open shaft');
      else {
        check('rope', 'open shaft: body path free and cable free', sep.open.path && sep.open.sight && sep.open.line === 0, j(sep.open));
        check('rope', 'rock only in the cable line: body path stays free, the cable test rejects that anchor', sep.cable.path === true && sep.cable.sightOld === false && sep.cable.lineOld > 0 && (!sep.cable.next || (sep.cable.next.sight && sep.cable.next.line === 0 && sep.cable.next.path && !(sep.cable.next.x === sep.open.x && sep.cable.next.y === sep.open.y))),
          `old anchor: body path ${sep.cable.path}, cable ${sep.cable.sightOld} (${sep.cable.lineOld} of 189 line samples in rock); next anchor ${j(sep.cable.next)}`);
        check('rope', 'rock only in the body path: the cable stays free, the body test rejects every anchor above the block', sep.body.path.ok === false && sep.body.sightOld === true && (!sep.body.next || (sep.body.next.y >= 81 && sep.body.next.path)),
          `old anchor: body stops at Y${r2(sep.body.path.y)}, cable ${sep.body.sightOld}; next anchor ${j(sep.body.next)}`);
      }
      check('rope', 'synthetic probes: no page errors', s.problems.length === 0, j(s.problems.slice(0, 3)));
    } finally { await s.context.close(); }

    // 4. real controls: dig a shaft with the pad, shoot the rope, climb, dig around and at the contact
    const g = await fresh(browser, meshUrl, 'pc');
    try {
      const page = g.page, ab = () => page.evaluate(() => window.__sandstarRopeAB.get().rope);
      await teleport(page, 46.5, 78);
      const c = await padCentre(page);
      await page.mouse.move(c.x, c.y + c.h * .3); await page.mouse.down();
      await page.waitForFunction(() => window.__sandstarDebug.get().y >= 84.8, null, { timeout: 25000 });
      await page.mouse.up(); await page.waitForTimeout(700);
      const floor = (await get(page)).y;
      const aim = await page.evaluate(() => window.__sandstarRopeAB.screen()), box = await page.locator('#world').boundingBox();
      await page.mouse.click(box.x + aim.x, box.y + aim.y - 65, { button: 'right' });
      await page.waitForFunction(() => window.__sandstarRopeAB.get().rope.active === true, null, { timeout: 6000 });
      const anchor = (await ab()).anchor, sup0 = await page.evaluate(a => window.__sandstarMesh.rope.support(a), anchor);
      check('rope', 'real controls: the rope catches in a pad-dug shaft and the contact sits on rock', !!anchor && sup0.hits > 0, `shaft floor Y${r2(floor)}, anchor tile X${anchor.x} Y${anchor.y}, contact (${r2(anchor.faceX)}, ${r2(anchor.faceY)}), rock in the contact disc ${sup0.hits}/${sup0.n}`);
      await page.keyboard.down('w');
      await page.waitForFunction(t => window.__sandstarDebug.get().y <= t + .35, anchor.targetY, { timeout: 15000 }).catch(() => {});
      await page.keyboard.up('w'); await page.waitForTimeout(500);
      const top = await get(page);
      check('rope', 'real controls: the climb reaches the rope end without entering rock', top.y <= anchor.targetY + .4 && !(await page.evaluate(() => { const g = window.__sandstarDebug.get(); return window.__sandstarDebug.collides(g.x, g.y); })) && (await ab()).active, `feet Y${r2(top.y)} (rope end Y${r2(anchor.targetY)})`);
      await page.screenshot({ path: path.join(out, 'rope-real-1-attached.png') });
      // frame-by-frame record of rope state and contact support
      await lib.run(page, `(()=>{window.__rope=[];const A=${j(anchor)};const f=()=>{window.__rope.push([rope.active?1:0,meshRopeSupport(A).hits,tile(A.x,A.y)?1:0]);requestAnimationFrame(f)};requestAnimationFrame(f)})()`);
      // rock removed next to the anchor tile, on the side away from the contact: the tile stands, the rope holds
      // a spot in reach, just outside the anchor tile and at least .95 from the contact (the pickaxe cuts .72 wide)
      const far = await page.evaluate(a => { const g = window.__sandstarDebug.get(), hx = g.x, hy = g.y - .5; let best = null;
        for (let y = a.y - 1; y <= a.y + 2; y += .05) for (let x = a.x - 1; x <= a.x + 2; x += .05) {
          if (Math.floor(x) === a.x && Math.floor(y) === a.y) continue;
          const out = Math.hypot(Math.max(a.x - x, 0, x - a.x - 1), Math.max(a.y - y, 0, y - a.y - 1)), dc = Math.hypot(x - a.faceX, y - a.faceY);
          if (out > .3 || out < .04 || dc < .95 || Math.hypot(x - hx, y - hy) > 1.85 || !window.__sandstarMesh.solid(x, y)) continue;
          if (!best || dc > best.dc) best = { x, y, dc }; }
        return best; }, anchor);
      const f0 = await page.evaluate(a => window.__sandstarMesh.frac(a.x, a.y), anchor);
      if (far) await holdAt(page, far.x, far.y, 1500, async () => (await page.evaluate(a => window.__sandstarMesh.frac(a.x, a.y), anchor)) < .9);
      const f1 = await page.evaluate(a => window.__sandstarMesh.frac(a.x, a.y), anchor), mid = await ab(), sup1 = mid.active ? await page.evaluate(a => window.__sandstarMesh.rope.support(a), mid.anchor) : { hits: -1, n: 113 };
      const tileMid = await lib.run(page, `tile(${anchor.x},${anchor.y})`);
      await page.screenshot({ path: path.join(out, 'rope-real-2-partly-dug.png') });
      check('rope', 'real controls: digging beside the anchor tile, away from the contact, keeps the rope while the tile stands', !!far && !!tileMid && mid.active && sup1.hits > 0 && f1 < f0, far ? `dug at (${r2(far.x)}, ${r2(far.y)}); anchor tile ${tileMid}, rock in it ${r2(f0 * 100)}% -> ${r2(f1 * 100)}%, contact rock ${sup1.hits}/${sup1.n}, rope on ${mid.active}` : 'no spot in reach');
      // dig at the contact until the rope lets go
      const y0 = (await get(page)).y;
      const released = await holdAt(page, anchor.faceX + (anchor.x + .5 - anchor.faceX) * .12, anchor.faceY + (anchor.y + .5 - anchor.faceY) * .12, 12000, async () => !(await ab()).active);
      const toast = await page.evaluate(() => document.getElementById('toast').textContent);
      await page.waitForTimeout(1500);
      await page.screenshot({ path: path.join(out, 'rope-real-3-released.png') });
      const rec = await page.evaluate(() => window.__rope), firstOff = rec.findIndex(e => e[0] === 0), unsupported = rec.filter(e => e[0] === 1 && (e[1] === 0 || e[2] === 0)).length;
      const lastOn = firstOff > 0 ? rec[firstOff - 1] : null, offAt = firstOff >= 0 ? rec[firstOff] : null, end = await get(page), inside = await page.evaluate(() => { const g = window.__sandstarDebug.get(); return window.__sandstarDebug.collides(g.x, g.y); });
      check('rope', 'real controls: digging at the contact releases the rope as soon as the contact rock is gone', released !== null && /로프가 풀렸어요/.test(toast) && unsupported <= 1 && !!offAt && (offAt[1] === 0 || offAt[2] === 0), `released after ${released} ms of digging; frames with the rope on and no contact rock or no anchor tile: ${unsupported}; last frame with the rope on had ${lastOn ? lastOn[1] : '?'} of 113 samples; first frame with the rope off: contact rock ${offAt ? offAt[1] : '?'}/113, anchor tile ${offAt && offAt[2] ? 'standing' : 'collected'}; notice "${toast}"`);
      check('rope', 'real controls: after the release the miner drops to the floor, not hanging and not inside rock', end.y > y0 + .5 && !inside, `feet Y${r2(y0)} -> Y${r2(end.y)}, inside rock ${inside}`);
      check('rope', 'real controls: no page errors', g.problems.length === 0, j(g.problems.slice(0, 3)));
    } finally { await g.context.close(); }

    // 5. decision 3, real controls: the anchor tile is collected while rock is left at the contact -> the rope lets go
    const h = await fresh(browser, meshUrl, 'pc');
    try {
      const page = h.page, ab = () => page.evaluate(() => window.__sandstarRopeAB.get().rope);
      await teleport(page, 46.5, 78);
      const c = await padCentre(page);
      await page.mouse.move(c.x, c.y + c.h * .3); await page.mouse.down();
      await page.waitForFunction(() => window.__sandstarDebug.get().y >= 84.8, null, { timeout: 25000 });
      await page.mouse.up(); await page.waitForTimeout(700);
      const aim = await page.evaluate(() => window.__sandstarRopeAB.screen()), box = await page.locator('#world').boundingBox();
      await page.mouse.click(box.x + aim.x, box.y + aim.y - 65, { button: 'right' });
      await page.waitForFunction(() => window.__sandstarRopeAB.get().rope.active === true, null, { timeout: 6000 });
      const anchor = (await ab()).anchor;
      await page.keyboard.down('w');
      await page.waitForFunction(t => window.__sandstarDebug.get().y <= t + .35, anchor.targetY, { timeout: 15000 }).catch(() => {});
      await page.keyboard.up('w'); await page.waitForTimeout(500);
      const y0 = (await get(page)).y, kind = await lib.run(page, `tile(${anchor.x},${anchor.y})`);
      await lib.run(page, `(()=>{window.__rope=[];const A=${j(anchor)};const f=()=>{window.__rope.push([rope.active?1:0,meshRopeSupport(A).hits,tile(A.x,A.y)?1:0]);requestAnimationFrame(f)};requestAnimationFrame(f)})()`);
      // dig the anchor tile on the side away from the contact until the tile itself is collected
      const far = { x: Math.max(anchor.x + .15, Math.min(anchor.x + .85, anchor.x + .5 - (anchor.faceX - (anchor.x + .5)) * .8)), y: Math.max(anchor.y + .15, Math.min(anchor.y + .85, anchor.y + .5 - (anchor.faceY - (anchor.y + .5)) * .8)) };
      const gone = await holdAt(page, far.x, far.y, 8000, async () => !(await lib.run(page, `tile(${anchor.x},${anchor.y})`)));
      await page.waitForTimeout(250);
      const toast = await page.evaluate(() => document.getElementById('toast').textContent), after = await ab();
      const rec = await page.evaluate(() => window.__rope), onWithoutTile = rec.filter(e => e[0] === 1 && e[2] === 0).length, lastOn = rec.filter(e => e[0] === 1).pop();
      const left = await page.evaluate(a => ({ frac: window.__sandstarMesh.frac(a.x, a.y), contact: window.__sandstarMesh.rope.support(a) }), anchor);
      await page.waitForTimeout(1300);
      await page.screenshot({ path: path.join(out, 'rope-real-4-anchor-tile-collected.png') });
      const end = await get(page), inside = await page.evaluate(() => { const g = window.__sandstarDebug.get(); return window.__sandstarDebug.collides(g.x, g.y); });
      check('rope', 'real controls: collecting the anchor tile releases the rope although rock is left at the contact', gone !== null && after.active === false && onWithoutTile <= 1 && left.contact.hits > 0 && /로프가 풀렸어요/.test(toast),
        `anchor tile X${anchor.x} Y${anchor.y} (${kind}) collected after ${gone} ms of digging at (${r2(far.x)}, ${r2(far.y)}); rock left in its cell ${r2(left.frac * 100)}%, at the contact ${left.contact.hits}/${left.contact.n}; frames with the rope on and the tile gone: ${onWithoutTile}; last frame with the rope on had contact rock ${lastOn ? lastOn[1] : '?'}/113; notice "${toast}"`);
      check('rope', 'real controls: after that release the miner drops, not hanging on the rubble and not inside rock', end.y > y0 + .5 && !inside, `feet Y${r2(y0)} -> Y${r2(end.y)}, inside rock ${inside}`);
      // the rubble takes no new rope: a fresh shot from below must pick another tile
      const again = await lib.run(page, `(()=>{const a=meshFindRopeAnchor(true);return a?{x:a.x,y:a.y,tile:tile(a.x,a.y)}:null})()`);
      check('rope', 'the rubble of the collected tile takes no new rope', !again || ((again.x !== anchor.x || again.y !== anchor.y) && !!again.tile), again ? `next anchor: tile X${again.x} Y${again.y} (${again.tile})` : 'no anchor from here');
      check('rope', 'real controls (anchor tile collected): no page errors', h.problems.length === 0, j(h.problems.slice(0, 3)));
    } finally { await h.context.close(); }
  },

  // Request 5: separate lab key, failure and recovery, the forced-size problem of the previous build
  async save(browser) {
    const MOCK = n => `(()=>{${CUT}p.x=46.5;p.y=78;saveGame(true);cut(46.96,78.94,13);
      const before=meshCore.sample(46.96,78.94),orig=meshCore.encode;
      meshCore.encode=()=>'X'.repeat(${n});const saved=saveGame(true);
      const skipped=typeof meshSaveSkipped!=='undefined'?meshSaveSkipped:null,fail=typeof meshSaveFail!=='undefined'&&meshSaveFail?meshSaveFail.reason:null;
      meshCore.encode=orig;const toast=$('toast').textContent;
      meshSeedBound=null;readGame();meshOn();
      return {key:SAVE_KEY,before,saved,skipped,fail,toast,after:meshCore.sample(46.96,78.94)}})()`;
    if (prevUrl) {
      const o = await fresh(browser, prevUrl, 'pc');
      try {
        const r = await lib.run(o.page, MOCK(1500001));
        check('save', 'previous build (1cc792b): the reported problem is reproduced — the save reports success, the dug corner is back after loading', r.saved === true && r.skipped === true && r.after > r.before + 50, `key ${r.key}; density at the cut ${r.before} -> ${r.after} after loading; saveGame ${r.saved}, surface skipped ${r.skipped}`);
      } finally { await o.context.close(); }
    } else note('save', 'previous build', 'no URL given, reproduction not run');

    const s = await fresh(browser, meshUrl, 'pc');
    try {
      const page = s.page;
      // 1. keys
      const keys0 = await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('sandstar-p1-world')));
      await teleport(page, 60.5, 78);
      const n0 = (await get(page)).mined;
      await holdAt(page, 61.5, 78.5, 2500, async () => (await get(page)).mined > n0);
      await page.evaluate(() => window.__sandstarDebug.save()); await page.waitForTimeout(200);
      const keys = await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('sandstar-p1-world')));
      check('save', 'the test build writes its own key and never the official one', keys.includes(LAB_KEY) && !keys.includes(OFFICIAL_KEY) && (await lib.run(page, 'SAVE_KEY')) === LAB_KEY, `keys after a save: ${j(keys)} (before: ${j(keys0)})`);
      // 2. the reviewer's forced size, on the new build: a save either holds the surface or fails as a whole
      const big = await lib.run(page, `(()=>{const t0=performance.now();for(let y=1;y<WH-1;y++)meshCore.carve({ax:1,ay:y,bx:WW-1,by:y,R:.75,inner:1,amount:.02,factorOf:()=>1});
        meshSaveDirty=true;const mem=meshCore.encode(),carveMs=performance.now()-t0,t1=performance.now(),saved=saveGame(true),saveMs=performance.now()-t1;
        const raw=localStorage.getItem(SAVE_KEY),stored=JSON.parse(raw),held=()=>JSON.stringify(Object.entries(game.inv).filter(e=>e[1]).sort()),mined=game.mined,inv=held();
        const t2=performance.now();meshSeedBound=null;readGame();meshOn();const loadMs=performance.now()-t2;
        return {chars:mem.length,total:raw.length,saved,storedSame:stored.meshMineV1.o===mem,back:meshCore.encode()===mem,state:game.mined===mined&&held()===inv,overrides:meshCore.overrideCount(),carveMs,saveMs,loadMs,fail:meshSaveFail}})()`);
      check('save', 'the largest surface this world can hold (every rock vertex changed) saves and loads back identically', big.saved === true && big.storedSame && big.back && big.state && !big.fail, `${big.overrides} vertices, surface ${big.chars} chars, whole save ${big.total} chars; save ${Math.round(big.saveMs)} ms, load ${Math.round(big.loadMs)} ms`);
      note('save', 'size ceiling', `a surface over 1,500,000 chars cannot be produced by digging in this world (the full-world worst case is ${big.chars} chars); the reviewer's 1,500,001 was a stand-in string, so the over-limit case is tested with a stand-in above the new limit`);
      const over = await lib.run(page, `(()=>{${CUT}saveGame(true);const good=localStorage.getItem(SAVE_KEY);
        cut(46.96,78.94,13);const mem=meshCore.encode(),orig=meshCore.encode;
        meshCore.encode=()=>'X'.repeat(MESH_SAVE_MAX+1);$('toast').textContent='';const saved=saveGame(true),toast=$('toast').textContent,fail=meshSaveFail?{...meshSaveFail}:null;
        const kept=localStorage.getItem(SAVE_KEY)===good;meshCore.encode=orig;
        const again=saveGame(true),toast2=$('toast').textContent,stored=JSON.parse(localStorage.getItem(SAVE_KEY));
        return {saved,toast,fail,kept,memSame:meshCore.encode()===mem,again,toast2,cleared:!meshSaveFail,storedSame:stored.meshMineV1.o===mem}})()`);
      check('save', 'a surface that cannot be stored: the save reports failure, tells the player and keeps the last good save', over.saved === false && over.kept && over.fail && over.fail.count === 1 && /저장 실패/.test(over.toast) && over.memSame, `saveGame ${over.saved}; notice "${over.toast}"; stored save unchanged ${over.kept}; reason "${over.fail && over.fail.reason}"`);
      check('save', 'the retry after the failure stores exactly what is in memory', over.again === true && over.cleared && over.storedSame && /복구/.test(over.toast2), `saveGame ${over.again}; notice "${over.toast2}"`);
      // 3. the browser refuses the write (quota): terrain and rewards stay together
      const q = await lib.run(page, `(()=>{${CUT}p.x=63.5;p.y=78;saveGame(true);const good=localStorage.getItem(SAVE_KEY),g0={mined:game.mined,dirt:game.inv.dirt||0,o:JSON.parse(good).meshMineV1.o};
        let n=0;for(;n<400&&tile(63,78);n++)cut(63.5,78.5,1);
        const g1={mined:game.mined,dirt:game.inv.dirt||0,o:meshCore.encode(),tile:tile(63,78)};
        const proto=Storage.prototype,orig=proto.setItem;let refused=0;proto.setItem=function(k,v){if(k===SAVE_KEY){refused++;throw new DOMException('quota','QuotaExceededError')}return orig.call(this,k,v)};
        $('toast').textContent='';const s1=saveGame(true),toast=$('toast').textContent,s2=saveGame(false),fail=meshSaveFail?{...meshSaveFail}:null,kept=localStorage.getItem(SAVE_KEY)===good,memSame=meshCore.encode()===g1.o;
        // what a reload during the failure would show: the last good save, terrain and rewards of the same moment
        const stored=JSON.parse(localStorage.getItem(SAVE_KEY)),reload={mined:stored.mined,dirt:stored.inv.dirt||0,o:stored.meshMineV1.o,edit:('63,78' in stored.edits)||Object.keys(stored.edits).some(k=>k==='63,78')};
        proto.setItem=orig;
        const s3=saveGame(true),toast3=$('toast').textContent,after=JSON.parse(localStorage.getItem(SAVE_KEY));
        meshSeedBound=null;readGame();meshOn();
        return {cuts:n,g0,g1:{mined:g1.mined,dirt:g1.dirt,tile:g1.tile},refused,s1,s2,toast,fail,kept,memSame,reload:{mined:reload.mined,dirt:reload.dirt,sameSurface:reload.o===g0.o},s3,toast3,cleared:!meshSaveFail,
          afterSame:after.meshMineV1.o===g1.o&&after.mined===g1.mined&&(after.inv.dirt||0)===g1.dirt,loaded:meshCore.encode()===g1.o&&game.mined===g1.mined&&(game.inv.dirt||0)===g1.dirt&&!tile(63,78)}})()`);
      check('save', 'storage refuses the write: both saves fail, the player is told, nothing in memory is lost', q.s1 === false && q.s2 === false && q.refused === 2 && q.fail && q.fail.count === 2 && /저장 실패/.test(q.toast) && q.memSame, `refused ${q.refused} writes; notice "${q.toast}"; a tile was dug in between (mined ${q.g0.mined} -> ${q.g1.mined}, dirt ${q.g0.dirt} -> ${q.g1.dirt})`);
      check('save', 'the stored save during the failure is the last good one: surface and rewards of the same moment', q.kept && q.reload.sameSurface && q.reload.mined === q.g0.mined && q.reload.dirt === q.g0.dirt, `stored: mined ${q.reload.mined}, dirt ${q.reload.dirt}, surface unchanged ${q.reload.sameSurface}`);
      check('save', 'after storage recovers, one save stores everything and a load gives back the same terrain and rewards', q.s3 === true && q.cleared && q.afterSame && q.loaded, `saveGame ${q.s3}; notice "${q.toast3}"; stored equals memory ${q.afterSame}; loaded equals memory ${q.loaded}`);
      check('save', 'no page errors', s.problems.length === 0, j(s.problems.slice(0, 3)));
    } finally { await s.context.close(); }

    // 4. the official save is only ever read: copy in, play, save, the official string is byte-identical
    const b = await fresh(browser, baseUrl, 'pc');
    let official;
    try {
      await teleport(b.page, 60.5, 78);
      const n0 = (await get(b.page)).mined;
      await holdAt(b.page, 61.5, 78.5, 2500, async () => (await get(b.page)).mined > n0);
      await b.page.evaluate(() => window.__sandstarDebug.save()); await b.page.waitForTimeout(200);
      official = await b.page.evaluate(k => localStorage.getItem(k), OFFICIAL_KEY);
    } finally { await b.context.close(); }
    const m = await lib.open(browser, meshUrl, 'pc', { probe: true });
    try {
      await m.context.addInitScript(({ k, v }) => { if (!sessionStorage.getItem('mesh-qa-fixture')) { localStorage.setItem(k, v); sessionStorage.setItem('mesh-qa-fixture', '1'); } }, { k: OFFICIAL_KEY, v: official });
      await m.page.reload({ waitUntil: 'load' }); await m.page.waitForFunction(() => !!window.__sandstarTitleP0);
      await lib.continueWorld(m.page);
      if ((await m.page.evaluate(() => window.__sandstarM1.state().region)) !== 'mine') await lib.enterMine(m.page, false);
      await teleport(m.page, 60.5, 78);
      const g0 = await get(m.page), was = JSON.parse(official);
      const n0 = g0.mined;
      await holdAt(m.page, 59.5, 78.5, 2500, async () => (await get(m.page)).mined > n0);
      await m.page.evaluate(() => window.__sandstarDebug.save()); await m.page.waitForTimeout(200);
      const now = await m.page.evaluate(([a, b]) => ({ official: localStorage.getItem(a), lab: localStorage.getItem(b) }), [OFFICIAL_KEY, LAB_KEY]);
      const lab = JSON.parse(now.lab);
      check('save', 'an official save is copied in read-only: progress carries over, the official string stays byte-identical', g0.mined === was.mined && now.official === official && lab.mined === was.mined + 1 && !!lab.meshMineV1, `official ${official.length} chars unchanged ${now.official === official}; lab save ${now.lab.length} chars, mined ${was.mined} -> ${lab.mined}`);
      note('save', 'save size', `tile save ${official.length} chars; lab save after one more tile ${now.lab.length} chars (surface field ${lab.meshMineV1.o.length} chars)`);
      check('save', 'copy-in: no page errors', m.problems.length === 0, j(m.problems.slice(0, 3)));
    } finally { await m.context.close(); }
  },

  // Reviewer item: full cargo, shared-edge erosion, reload, unload -> exactly one payout
  async cargo(browser) {
    const r = {};
    for (const [label, url, key] of [['base', baseUrl, OFFICIAL_KEY], ['mesh', meshUrl, LAB_KEY]]) {
      const s = await fresh(browser, url, 'pc');
      try {
        const page = s.page, o = {};
        // sig: the 25 density vertices of the tile; px: its 16 x 16 texels in the terrain picture
        const read = () => lib.run(page, `(()=>{const M=typeof meshCore!=='undefined'&&meshCore?meshCore:null,v=[];let px=null;
          if(M){for(let b=0;b<=4;b++)for(let a=0;a<=4;a++)v.push(M.sample(61+a/4,78+b/4));const pic=meshPictures.get(9*M.CX+7);px=pic&&!pic.dirty?Array.from(pic.ctx.getImageData(80,96,16,16).data).join():null;}
          return {copper:game.inv.copper||0,dirt:game.inv.dirt||0,tile:tile(61,78),left:tile(60,78),below:tile(61,79),load:ssCargoLoad(),max:SS_CARGO_MAX,can:ssCargoCanCollect('copper',1),frac:M?M.tileFrac(61,78):null,sig:v.join(),px,mined:game.mined,toast:$('toast').textContent}})()`);
        await teleport(page, 60.5, 78);
        await lib.run(page, `(()=>{setTile(61,78,'copper');const need=Math.ceil((SS_CARGO_MAX-ssCargoLoad())/SS_CARGO_WEIGHTS.orecoal);game.inv.orecoal=(game.inv.orecoal||0)+need;game.cargoTrial.carried.orecoal=(game.cargoTrial.carried.orecoal||0)+need;window.__fill=need})()`);
        await page.waitForTimeout(300);
        o.start = await read();
        await holdAt(page, 61.5, 78.5, 2500);
        o.direct = await read();
        // dig its neighbours away (the tile under the miner, then the one below the copper), then work on the freed edges and the corner
        await holdAt(page, 60.5, 78.5, 4000, async () => !(await read()).left); await page.waitForTimeout(500);
        await holdAt(page, 61.5, 79.5, 6000, async () => !(await read()).below);
        await holdAt(page, 61.03, 78.5, 1200); await holdAt(page, 61.5, 78.97, 1200); await holdAt(page, 61.03, 78.97, 1000); await holdAt(page, 61.5, 78.03, 1000);
        o.eroded = await read();
        await page.screenshot({ path: path.join(out, `cargo-full-${label}.png`) });
        await page.evaluate(() => window.__sandstarDebug.save()); await page.waitForTimeout(200);
        o.savedHasTile = await page.evaluate(k => { const g = JSON.parse(localStorage.getItem(k)); return { copper: g.inv.copper || 0, mined: g.mined }; }, key);
        await page.reload({ waitUntil: 'load' }); await page.waitForFunction(() => !!window.__sandstarTitleP0);
        await lib.continueWorld(page);
        if ((await page.evaluate(() => window.__sandstarM1.state().region)) !== 'mine') await lib.enterMine(page, false);
        await teleport(page, 60.5, 78);
        o.reloaded = await read();
        await holdAt(page, 61.5, 78.5, 1500);
        o.afterReloadHit = await read();
        await lib.run(page, `(()=>{const n=game.cargoTrial.carried.orecoal||0;game.cargoTrial.carried.orecoal=0;game.inv.orecoal=Math.max(0,(game.inv.orecoal||0)-n)})()`);
        o.unloaded = await read();
        o.payMs = await holdAt(page, 61.5, 78.5, 15000, async () => (await read()).copper > o.unloaded.copper);
        o.paid = await read();
        await holdAt(page, 61.5, 78.5, 1200); await holdAt(page, 61.3, 78.7, 900);
        o.again = await read();
        o.problems = s.problems.slice();
        r[label] = o;
      } finally { await s.context.close(); }
    }
    const b = r.base, m = r.mesh;
    check('cargo', 'full cargo: hitting the copper tile pays nothing and the tile stays', m.start.can === false && m.direct.copper === m.start.copper && m.direct.tile === 'copper' && b.direct.copper === b.start.copper && b.direct.tile === 'copper', `load ${r2(m.start.load)}/${m.start.max} kg; mesh copper ${m.start.copper} -> ${m.direct.copper}, tile left ${r2(m.direct.frac * 100)}%`);
    // decision 4: nothing of a blocked tile is seen to wear away
    check('cargo', 'full cargo: 2.5 s of direct hits leave the blocked tile exactly as it was (rock, every density vertex, every texel of its picture)', m.direct.frac === m.start.frac && m.direct.sig === m.start.sig && m.start.px !== null && m.direct.px === m.start.px && /화물/.test(m.direct.toast), `rock ${r2(m.start.frac * 100)}% -> ${r2(m.direct.frac * 100)}%; 25 vertices identical ${m.direct.sig === m.start.sig}; 256 texels identical ${m.direct.px === m.start.px}; notice "${m.direct.toast}"`);
    check('cargo', 'full cargo: digging the neighbours away and working on the freed edges and corner does not cut the blocked tile', m.eroded.tile === 'copper' && m.eroded.copper === m.start.copper && m.eroded.frac === m.start.frac && m.eroded.sig === m.start.sig && !m.eroded.left && !m.eroded.below, `rock ${r2(m.start.frac * 100)}% -> ${r2(m.eroded.frac * 100)}%; 25 vertices identical ${m.eroded.sig === m.start.sig}; neighbour on the left collected (${!m.eroded.left}), neighbour below collected (${!m.eroded.below}), load ${r2(m.eroded.load)}/${m.eroded.max} kg`);
    check('cargo', 'save and reload with the eroded tile: tile, remaining rock, cargo and counts are the same', m.reloaded.tile === 'copper' && Math.abs(m.reloaded.frac - m.eroded.frac) < 1e-9 && m.reloaded.copper === m.eroded.copper && m.reloaded.mined === m.eroded.mined && Math.abs(m.reloaded.load - m.eroded.load) < 1e-6 && m.afterReloadHit.copper === m.eroded.copper && m.afterReloadHit.tile === 'copper', `after reload: tile ${m.reloaded.tile}, ${r2(m.reloaded.frac * 100)}% left, load ${r2(m.reloaded.load)} kg, copper ${m.reloaded.copper}`);
    check('cargo', 'after unloading the tile pays exactly once, the same amount as in the tile build', m.payMs !== null && b.payMs !== null && m.paid.copper - m.unloaded.copper === b.paid.copper - b.unloaded.copper && m.paid.copper - m.unloaded.copper >= 1 && m.paid.tile === null, `tile build +${b.paid.copper - b.unloaded.copper} copper in ${b.payMs} ms, mesh +${m.paid.copper - m.unloaded.copper} copper in ${m.payMs} ms`);
    check('cargo', 'digging on at the same spot pays nothing more', m.again.copper === m.paid.copper && b.again.copper === b.paid.copper, `mesh copper ${m.paid.copper} -> ${m.again.copper}`);
    check('cargo', 'no page errors', b.problems.length === 0 && m.problems.length === 0, j(m.problems.slice(0, 3)));
  },

  // decision 2: materials are paid one item a collected tile through a ledger kept apart from the terrain; removed volume is on record only
  async ledger(browser) {
    const LEDGER = `(()=>{const a={};let r=0,paid=0,due=0;for(const k of meshLedger.kinds()){a[k]=meshLedger.account(k);r+=a[k].r;paid+=a[k].p;due+=a[k].due;}
      const inv={};let items=0;for(const [k,n] of Object.entries(game.inv))if(n){inv[k]=n;items+=n;}
      return {a,r,paid,due,open:meshLedger.openCount(),openQ:meshLedger.openTotal(),log:meshLedger.log(),inv,items,mined:game.mined,load:ssCargoLoad(),max:SS_CARGO_MAX,id:meshId}})()`;
    const sound = L => Object.values(L.a).every(v => Number.isInteger(v.r) && v.due === 0 && v.p === v.c + v.x && v.r >= 64 * v.c);
    const s = await fresh(browser, meshUrl, 'pc');
    try {
      const page = s.page, read = () => lib.run(page, LEDGER);
      // 1. real controls: a pad-dug shaft
      await teleport(page, 46.5, 78);
      const L0 = await read(), c = await padCentre(page);
      await page.mouse.move(c.x, c.y + c.h * .3); await page.mouse.down(); await page.waitForTimeout(3500); await page.mouse.up(); await page.waitForTimeout(400);
      const L1 = await read(), tiles1 = L1.mined - L0.mined;
      check('ledger', 'pad-dug shaft: every collected tile is on record as one whole unit (64), rock shaved off standing tiles on top of that', tiles1 >= 5 && L1.r - L0.r === 64 * tiles1 + (L1.openQ - L0.openQ), `${tiles1} tiles collected; credited ${L1.r - L0.r} = 64 x ${tiles1} + ${L1.openQ - L0.openQ} from ${L1.open} standing tiles`);
      check('ledger', 'pad-dug shaft: one item a collected tile, nothing for rock shaved off tiles that still stand', sound(L1) && L1.items - L0.items === L1.paid - L0.paid && L1.items - L0.items === tiles1 && L1.openQ - L0.openQ > 0, `${tiles1} tiles collected, bag +${L1.items - L0.items}, ledger paid +${L1.paid - L0.paid}; ${L1.openQ - L0.openQ} units shaved off the walls are on record and paid nothing; accounts ${j(L1.a)}`);
      // 2. volume cut from several standing tiles is recorded and pays nothing before a tile is collected (state-level cuts)
      const spot = await page.evaluate(() => { const d = window.__sandstarDebug; for (let y = 90; y < 130; y++) for (let x = 100; x < 140; x++) { let ok = true; for (let b = -1; b <= 1 && ok; b++) for (let a = -1; a <= 9; a++) if (d.tile(x + a, y + b) !== 'stone') { ok = false; break; } if (ok) return { x, y }; } return null; });
      await teleport(page, spot.x + .5, spot.y - 3);
      // cuts on the corners shared by four stone tiles: a little of each, none of them close to giving way
      const pool = await lib.run(page, `(()=>{${CUT}const X=${spot.x},Y=${spot.y},m0=game.mined,s0=game.inv.stone||0,r0=meshLedger.account('stone').r;const steps=[];
        for(const k of [1,3,5]){const four=()=>Math.min(meshCore.tileFrac(X+k-1,Y-1),meshCore.tileFrac(X+k,Y-1),meshCore.tileFrac(X+k-1,Y),meshCore.tileFrac(X+k,Y));
          let n=0;while(four()>.8&&n<200){cut(X+k,Y,1);n++;}
          steps.push({corner:X+k,left:four(),stone:(game.inv.stone||0)-s0,credited:meshLedger.account('stone').r-r0,collected:game.mined-m0});}
        let standing=true;for(let a=0;a<=5;a++)for(const b of [-1,0])if(tile(X+a,Y+b)!=='stone')standing=false;
        return {steps,standing}})()`);
      const lastStep = pool.steps[pool.steps.length - 1];
      check('ledger', 'partly dug tiles: more than two tiles of volume is on record and nothing is paid while every tile still stands', pool.standing && lastStep.credited > 128 && pool.steps.every(e => e.stone === 0) && lastStep.collected === 0, pool.steps.map(e => `corner X${e.corner}: least rock left in its four tiles ${r2(e.left * 100)}%, on record ${e.credited} in all, stone +${e.stone}`).join(' · ') + `; tiles collected ${lastStep.collected}`);
      // 3. those tiles are then collected: each one adds only what it had left
      const L2 = await read();
      const fin = await lib.run(page, `(()=>{${CUT}const X=${spot.x},Y=${spot.y},out=[];
        for(const k of [0,2]){const q=meshLedger.openQ(Y*WW+X+k),r0=meshLedger.account('stone').r,o0=meshLedger.openTotal();let n=0;while(tile(X+k,Y)&&n<600){cut(X+k+.5,Y+.5,1);n++;}
          out.push({tile:X+k,had:q,added:meshLedger.account('stone').r-r0,elsewhere:meshLedger.openTotal()-o0+q,gone:!tile(X+k,Y)});}
        const r1=meshLedger.account('stone').r,o1=meshLedger.openTotal(),f1=meshCore.tileFrac(X,Y);cut(X+.5,Y+.5,60);cut(X+.3,Y+.7,60);
        return {out,rubble:meshLedger.account('stone').r-r1,toNeighbours:meshLedger.openTotal()-o1,own:meshLedger.openQ(Y*WW+X),rubbleWas:f1,rubbleLeft:meshCore.tileFrac(X,Y)}})()`);
      const L3 = await read();
      check('ledger', 'collecting a partly dug tile records only the rest of its unit and pays one item', fin.out.every(e => e.gone && e.had > 0 && e.added === 64 - e.had + e.elsewhere) && sound(L3) && L3.r - L2.r === 64 * (L3.mined - L2.mined) + (L3.openQ - L2.openQ) && L3.inv.stone - (L2.inv.stone || 0) === L3.mined - L2.mined, fin.out.map(e => `X${e.tile}: ${e.had} on record before, ${e.added - e.elsewhere} more at collection (${e.elsewhere} went to its neighbours)`).join(' · ') + `; ${L3.mined - L2.mined} tiles collected, bag stone ${L2.inv.stone || 0} -> ${L3.inv.stone}`);
      check('ledger', 'rubble left in the cell of a collected tile pays nothing', fin.rubbleLeft < fin.rubbleWas && fin.own === 0 && fin.rubble === fin.toNeighbours, `rubble in the collected cell ${r2(fin.rubbleWas * 100)}% -> ${r2(fin.rubbleLeft * 100)}%: credited to that cell 0; the ${fin.rubble} units credited meanwhile were all cut off standing neighbours`);
      // 4. save and reload: accounts, open credits and history come back, bound to the same surface
      await page.evaluate(() => window.__sandstarDebug.save()); await page.waitForTimeout(200);
      const stored = await page.evaluate(k => { const g = JSON.parse(localStorage.getItem(k)); return { ledger: g.meshLedgerV1, surface: g.meshMineV1.id, chars: JSON.stringify(g.meshLedgerV1).length, official: Object.keys(localStorage).includes('sandstar-p1-world-v1:official-m25d') }; }, LAB_KEY);
      await page.reload({ waitUntil: 'load' }); await page.waitForFunction(() => !!window.__sandstarTitleP0);
      await lib.continueWorld(page);
      if ((await page.evaluate(() => window.__sandstarM1.state().region)) !== 'mine') await lib.enterMine(page, false);
      await teleport(page, spot.x + .5, spot.y - 3);
      const L4 = await read();
      check('ledger', 'save and reload: the ledger comes back as it was and belongs to the same surface', stored.ledger && stored.ledger.id === stored.surface && !stored.official && j(L4.a) === j(L3.a) && L4.openQ === L3.openQ && L4.open === L3.open && j(L4.log) === j(L3.log) && j(L4.inv) === j(L3.inv), `ledger field ${stored.chars} chars, ${L4.open} standing tiles with credit (${L4.openQ} units), ${L4.log.length} history lines; lab key only`);
      const more = await lib.run(page, `(()=>{${CUT}const X=${spot.x},Y=${spot.y},q=meshLedger.openQ(Y*WW+X+4),r0=meshLedger.account('stone').r,o0=meshLedger.openTotal();let n=0;while(tile(X+4,Y)&&n<600){cut(X+4.5,Y+.5,1);n++;}
        return {had:q,added:meshLedger.account('stone').r-r0,elsewhere:meshLedger.openTotal()-o0+q,gone:!tile(X+4,Y)}})()`);
      const L5 = await read();
      check('ledger', 'after the reload a partly dug tile still adds only the rest of its unit and pays one item', more.gone && more.had > 0 && more.added === 64 - more.had + more.elsewhere && sound(L5) && L5.inv.stone - L4.inv.stone === L5.mined - L4.mined, `X${spot.x + 4}: ${more.had} on record before the save, ${more.added - more.elsewhere} more at collection; bag stone ${L4.inv.stone} -> ${L5.inv.stone}`);
      note('ledger', 'history (last payments: number, material, items, tile, volume on record, paid total)', j(L5.log.slice(-4)));
      // 5. a refused write: bag, ledger and terrain go back together to the last good save
      const refused = await lib.run(page, `(()=>{${CUT}const X=${spot.x},Y=${spot.y};saveGame(true);const good=localStorage.getItem(SAVE_KEY);
        const proto=Storage.prototype,orig=proto.setItem;proto.setItem=function(k,v){if(k===SAVE_KEY)throw new DOMException('quota','QuotaExceededError');return orig.call(this,k,v)};
        let n=0;while(tile(X+6,Y)&&n<600){cut(X+6.5,Y+.5,1);n++;}const during={stone:game.inv.stone,r:meshLedger.account('stone').r,mined:game.mined};
        const saved=saveGame(true);proto.setItem=orig;const same=localStorage.getItem(SAVE_KEY)===good;
        meshSeedBound=null;readGame();meshOn();
        return {saved,same,during,after:{stone:game.inv.stone,r:meshLedger.account('stone').r,mined:game.mined,tile:tile(X+6,Y),p:meshLedger.account('stone').p}}})()`);
      check('ledger', 'refused save: after loading, bag, ledger and tile are those of the last good save together', refused.saved === false && refused.same && refused.after.tile === 'stone' && refused.after.r === L5.r - (L5.r - L5.a.stone.r) && refused.after.stone === L5.inv.stone && refused.after.mined === L5.mined && refused.during.mined === L5.mined + 1, `during: stone ${refused.during.stone}, credited ${refused.during.r}, tiles ${refused.during.mined}; after loading: stone ${refused.after.stone}, credited ${refused.after.r}, tiles ${refused.after.mined}, tile back (${refused.after.tile})`);
      // 6. a ledger that does not hold together, or belongs to another surface, is not used
      const bad = await lib.run(page, `(()=>{const X=${spot.x},Y=${spot.y};saveGame(true);const raw=localStorage.getItem(SAVE_KEY),out={};
        const load=(name,edit)=>{const g=JSON.parse(raw);edit(g.meshLedgerV1);localStorage.setItem(SAVE_KEY,JSON.stringify(g));meshSeedBound=null;const ok=readGame();meshOn();
          out[name]={ok,kinds:meshLedger.kinds().length,open:meshLedger.openCount(),stone:game.inv.stone,mined:game.mined};};
        load('paidTooMuch',l=>{l.a.stone[3]+=5});load('otherSurface',l=>{l.id='someone-else'});load('brokenCredits',l=>{l.o='AAAA'});load('olderFormat',l=>{l.v=1;for(const k of Object.keys(l.a))l.a[k].splice(1,1)});
        ${CUT}const s0=game.inv.stone;let n=0;while(tile(X+8,Y)&&n<600){cut(X+8.5,Y+.5,1);n++;}out.pay={gone:!tile(X+8,Y),stone:game.inv.stone-s0,acct:meshLedger.account('stone')};
        localStorage.setItem(SAVE_KEY,raw);meshSeedBound=null;readGame();meshOn();out.restored=meshLedger.account('stone').r;return out})()`);
      check('ledger', 'a damaged or foreign ledger is refused as a whole; the game loads and tiles then pay as whole tiles', ['paidTooMuch', 'otherSurface', 'brokenCredits', 'olderFormat'].every(k => bad[k].ok && bad[k].kinds === 0 && bad[k].open === 0 && bad[k].stone === L5.inv.stone && bad[k].mined === L5.mined) && bad.pay.gone && bad.pay.stone === 1 && bad.pay.acct.p === 1 && bad.restored === L5.a.stone.r, `paid more than collected / other surface id / broken credit list / the earlier volume-paid format: each loads with an empty ledger and the bag unchanged (stone ${bad.paidTooMuch.stone}); the next tile pays +${bad.pay.stone}`);
      check('ledger', 'no page errors', s.problems.length === 0, j(s.problems.slice(0, 3)));
    } finally { await s.context.close(); }

    // 7. ore bonus (pickaxe ore affinity): one roll per tile, as in the tile build
    const r = {};
    for (const [label, url] of [['base', baseUrl], ['mesh', meshUrl]]) {
      const g = await fresh(browser, url, 'pc');
      try {
        const page = g.page;
        const t = await lib.run(page, `(()=>{game.pickaxeForge.rank=Math.max(game.pickaxeForge.rank||0,7);game.pickaxeForge.affinity='ore';game.tool='pickaxe';const rate=pickaxeOreBonusRate();
          for(let y=80;y<170;y++)for(let x=60;x<470;x++){const t=tile(x,y);if(t&&SS_CARGO_WEIGHTS[t]&&rand(x,y,943)<rate&&[[-1,0],[-1,-1],[-2,0],[-2,-1]].every(([a,b])=>['stone','dirt'].includes(tile(x+a,y+b)))&&solid(tile(x-1,y+1)))return {x,y,t,rate,affinity:equippedAffinity()};}return null})()`);
        if (!t) { r[label] = null; continue; }
        await page.evaluate(([x, y]) => { const d = window.__sandstarDebug; d.teleport(x - .5, y + .98); d.mine(x - 1, y); d.mine(x - 1, y - 1); }, [t.x, t.y]);
        await page.waitForTimeout(1300);
        const before = await lib.run(page, `({n:game.inv[${j(t.t)}]||0,bonus:game.pickaxeForge.bonusOreDrops||0,load:ssCargoLoad()})`);
        const ms = await holdAt(page, t.x + .5, t.y + .5, 15000, async () => !(await lib.run(page, `tile(${t.x},${t.y})`)));
        await page.waitForTimeout(200);
        const after = await lib.run(page, `({n:game.inv[${j(t.t)}]||0,bonus:game.pickaxeForge.bonusOreDrops||0,load:ssCargoLoad(),acct:typeof meshLedger!=='undefined'&&meshLedger?meshLedger.account(${j(t.t)}):null})`);
        r[label] = { t, ms, gain: after.n - before.n, bonus: after.bonus - before.bonus, kg: after.load - before.load, acct: after.acct, problems: g.problems.slice() };
      } finally { await g.context.close(); }
    }
    if (!r.base || !r.mesh) note('ledger', 'ore bonus', 'no ore tile with a winning bonus roll and room to stand next to it; not run');
    else {
      check('ledger', 'ore bonus: the same tile pays the same items and cargo weight as in the tile build, the bonus once', r.mesh.t.x === r.base.t.x && r.mesh.t.y === r.base.t.y && r.mesh.gain === r.base.gain && r.base.gain === 2 && r.mesh.bonus === 1 && Math.abs(r.mesh.kg - r.base.kg) < 1e-6 && r.mesh.acct.x === 1,
        `${r.mesh.t.t} at X${r.mesh.t.x} Y${r.mesh.t.y} (bonus rate ${r.mesh.t.rate}): tile build +${r.base.gain} (${r2(r.base.kg)} kg), mesh +${r.mesh.gain} (${r2(r.mesh.kg)} kg), ledger ${j(r.mesh.acct)}`);
      check('ledger', 'ore bonus: no page errors', r.base.problems.length === 0 && r.mesh.problems.length === 0, j(r.mesh.problems.slice(0, 3)));
    }
  },

  // M8: two fingers at once, cancel, rotation
  // Pad digging against the tile build: slanted cuts sink a shaft two tiles wide, a level cut
  // takes the one tile beside the miner. Touch pad, phone layout, seed 123456, X46.5.
  async pad(browser) {
    const DIR = { dr: [22, 22], dl: [-22, 22], d: [0, 28], r: [28, 0], l: [-28, 0] };
    const padHold = async (page, cdp, dir, ms) => {
      const c = await padCentre(page), d = DIR[dir];
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: c.x, y: c.y }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: c.x + d[0], y: c.y + d[1] }] });
      await page.waitForTimeout(ms);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForTimeout(700);
    };
    const run = async (url, { x = 46.5, tool = 'pickaxe', pre = null, sideTool = null, dir, ms = 3000 }) => {
      const s = await fresh(browser, url, 'm390');
      try {
        const page = s.page, cdp = await s.context.newCDPSession(page);
        await teleport(page, x, 78, 500);
        await page.evaluate(t => window.__sandstarDebug.setTool(t), tool);
        if (pre) { await padHold(page, cdp, pre, 1500); if (sideTool) await page.evaluate(t => window.__sandstarDebug.setTool(t), sideTool); }
        const a = await get(page), e0 = new Set(Object.keys((await lib.run(page, 'game.edits'))));
        await padHold(page, cdp, dir, ms);
        const b = await get(page), cells = Object.keys(await lib.run(page, 'game.edits')).filter(k => !e0.has(k));
        const inside = await lib.run(page, `collides(p.x,p.y)`);
        return { tiles: b.mined - a.mined, dy: b.y - a.y, dx: b.x - a.x, cells, cols: [...new Set(cells.map(k => +k.split(',')[0]))].sort((p, q) => p - q), inside, problems: s.problems.slice() };
      } finally { await s.context.close(); }
    };
    const problems = [];
    const pair = async opt => { const b = await run(baseUrl, opt), m = await run(meshUrl, opt); problems.push(...b.problems, ...m.problems); return { b, m }; };
    const fmt = v => `${v.tiles} tiles, ${r2(v.dy)} down`;
    // 1. the reviewer's case: pad down-right for 3 s, twice
    const runs = [await pair({ dir: 'dr' }), await pair({ dir: 'dr' })];
    check('pad', 'down-right, 3 s, pickaxe: the miner sinks and collects about as many tiles as in the tile build (two runs)', runs.every(({ b, m }) => b.tiles >= 8 && Math.abs(m.tiles - b.tiles) <= 2 && Math.abs(m.dy - b.dy) <= 1.5 && m.dy >= 4 && !m.inside),
      runs.map(({ b, m }, i) => `run ${i + 1}: tile build ${fmt(b)}; mesh ${fmt(m)}`).join(' · '));
    check('pad', 'down-right: the shaft takes the same two columns as in the tile build and the miner does not move sideways', runs.every(({ b, m }) => j(m.cols) === j(b.cols) && Math.abs(m.dx) < .05 && Math.abs(b.dx) < .05), `columns: tile build ${j(runs[0].b.cols)}, mesh ${j(runs[0].m.cols)}`);
    // 2. other times, the other side, the other tools
    const more = [];
    for (const opt of [{ dir: 'dr', ms: 2000 }, { dir: 'dr', ms: 4500 }, { dir: 'dl' }, { dir: 'dr', tool: 'drill' }, { dir: 'dr', tool: 'hammer' }]) more.push({ opt, ...(await pair(opt)) });
    check('pad', 'slanted cuts at 2 s and 4.5 s, to the left, and with drill and hammer stay close to the tile build', more.every(({ b, m }) => Math.abs(m.tiles - b.tiles) <= 2 && Math.abs(m.dy - b.dy) <= 1.5 && !m.inside),
      more.map(({ opt, b, m }) => `${opt.dir} ${(opt.ms || 3000) / 1000} s ${opt.tool || 'pickaxe'}: tile build ${fmt(b)}; mesh ${fmt(m)}`).join(' · '));
    // 3. a level cut in dense rock (at the bottom of a pad-dug shaft): one tile, as in the tile build
    const side = [];
    for (const opt of [{ pre: 'd', dir: 'r' }, { pre: 'd', dir: 'l' }, { pre: 'd', dir: 'r', sideTool: 'drill' }, { pre: 'd', dir: 'r', sideTool: 'hammer' }]) side.push({ opt, ...(await pair(opt)) });
    check('pad', 'sideways from a standing spot in dense rock: one tile, as in the tile build (pickaxe both ways, drill, hammer)', side.every(({ b, m }) => b.tiles === 1 && m.tiles === 1 && j(m.cells) === j(b.cells)),
      side.map(({ opt, b, m }) => `${opt.dir} ${opt.sideTool || 'pickaxe'}: tile build ${b.tiles} (${b.cells.join(' ')}); mesh ${m.tiles} (${m.cells.join(' ')})`).join(' · '));
    // 4. where the two builds part: the tile build sinks only when the body fits the one-tile hole under it
    //    (about .34 to .54 into the tile); the mesh cut is as wide as the body wherever the miner stands
    const off = [];
    for (const x of [46.38, 60.3, 60.75]) off.push({ x, ...(await pair({ dir: 'dr', x })) });
    note('pad', 'down-right from spots that are not in the middle of a tile', off.map(({ x, b, m }) => `X${x}: tile build ${fmt(b)}; mesh ${fmt(m)} in columns ${j(m.cols)}`).join(' · ') + '. Off-centre the tile build stops after the tiles in reach because the body does not fit the hole; the mesh goes on down');
    // 5. a drill-dug shaft leaves the miner standing above the grid line; a level cut then has to open both rows the body is in
    const drillSide = await pair({ tool: 'drill', pre: 'd', dir: 'r' });
    note('pad', 'sideways after a drill-dug shaft', `tile build ${drillSide.b.tiles} tile(s); mesh ${drillSide.m.tiles} tile(s) (${drillSide.m.cells.join(' ')}): one column deep. Rubble of a collected tile under the feet is cleared first, then one tile is taken as in the tile build; when the shaft ends in a tile that is dug only in part, that tile is collected as well`);
    check('pad', 'no page errors', problems.length === 0, j(problems.slice(0, 3)));
  },
  async mobile(browser) {
    const r = await both(browser, 'm390', async (s, label) => {
      const page = s.page, o = {}, cdp = await s.context.newCDPSession(page);
      await teleport(page, 60.5, 78);
      const c = await padCentre(page);
      // pad and a second finger on the rock at the same time
      const g0 = await get(page), rock = await at(page, 61.5, 78.5);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: c.x, y: c.y, id: 1 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: c.x, y: c.y + 28, id: 1 }] });
      await page.waitForTimeout(300);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: c.x, y: c.y + 28, id: 1 }, { x: rock.x, y: rock.y, id: 2 }] });
      await page.waitForTimeout(1200);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ x: c.x, y: c.y + 28, id: 1 }] });
      await page.waitForTimeout(200);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForTimeout(400);
      const g1 = await get(page); await page.waitForTimeout(600); const g2 = await get(page);
      o.two = { mined: g1.mined - g0.mined, after: g2.mined - g1.mined };
      // cancel in the middle of a pad dig
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: c.x, y: c.y, id: 1 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: c.x, y: c.y + 28, id: 1 }] });
      await page.waitForTimeout(600);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
      await page.waitForTimeout(350);
      const g3 = await get(page); await page.waitForTimeout(800); const g4 = await get(page);
      o.cancel = { during: g3.mined - g2.mined, after: g4.mined - g3.mined, moved: Math.abs(g4.y - g3.y) > .6 };
      // rotate to landscape and back
      await page.setViewportSize({ width: 844, height: 390 }); await page.waitForTimeout(900);
      const c2 = await padCentre(page), g5 = await get(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: c2.x, y: c2.y, id: 1 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: c2.x, y: c2.y + 28, id: 1 }] });
      await page.waitForTimeout(1200);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForTimeout(400);
      const g6 = await get(page);
      await page.screenshot({ path: path.join(out, `mobile-rotated-${label}.png`) });
      await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(900);
      o.rotate = { mined: g6.mined - g5.mined, inside: await page.evaluate(() => { const g = window.__sandstarDebug.get(); return window.__sandstarDebug.collides(g.x, g.y); }), meshOn: (await mesh(page))?.on ?? null };
      await page.screenshot({ path: path.join(out, `mobile-back-${label}.png`) });
      return o;
    });
    const b = r.base, m = r.mesh;
    check('mobile', 'pad and a second finger on the rock together: digging goes on and stops when both lift', m.two.mined >= 1 && m.two.after === 0, `tile build mined ${b.two.mined} (+${b.two.after} after lifting), mesh mined ${m.two.mined} (+${m.two.after})`);
    check('mobile', 'touch cancel in the middle of a dig stops the dig', m.cancel.after === 0 && b.cancel.after === 0, `tile build +${b.cancel.during} during, +${b.cancel.after} after cancel; mesh +${m.cancel.during} during, +${m.cancel.after} after`);
    check('mobile', 'rotation to landscape and back: the mesh stays on, the pad digs, the miner is not inside rock', m.rotate.meshOn === true && m.rotate.mined >= 1 && !m.rotate.inside, `mined in landscape: tile build ${b.rotate.mined}, mesh ${m.rotate.mined}`);
    check('mobile', 'no page errors', b.problems.length === 0 && m.problems.length === 0, j(m.problems.slice(0, 3)));
    note('mobile', 'Android device', 'NOT_RUN — only Chromium phone emulation (390x844, 844x390, touch events) runs here; no real device is attached');
  },

  // M6~M7: save size, frame time and memory, tile build next to the mesh build
  async perf(browser) {
    const r = {};
    for (const mode of ['pc', 'm390']) {
      r[mode] = await both(browser, mode, async (s, label) => {
        const page = s.page, o = {}, cdp = await s.context.newCDPSession(page);
        await cdp.send('Performance.enable');
        const heap = async () => { await cdp.send('HeapProfiler.collectGarbage').catch(() => {}); const m = (await cdp.send('Performance.getMetrics')).metrics; return m.find(x => x.name === 'JSHeapUsedSize').value / 1048576; };
        const frames = ms => page.evaluate(ms => new Promise(res => { const d = []; let last = performance.now(); const t0 = last; const f = () => { const now = performance.now(); d.push(now - last); last = now; now - t0 < ms ? requestAnimationFrame(f) : res(d); }; requestAnimationFrame(f); }), ms);
        const stat = d => { const a = d.slice().sort((x, y) => x - y); return { avg: d.reduce((x, y) => x + y, 0) / d.length, p95: a[Math.floor(a.length * .95)], worst: a[a.length - 1] }; };
        await teleport(page, 60.5, 78, 2000);
        o.heapIdle = await heap(); o.idle = stat(await frames(2000));
        const c = await padCentre(page), rec = frames(3200);
        if (s.mobile) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: c.x, y: c.y }] }); await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: c.x, y: c.y + 28 }] }); await page.waitForTimeout(3000); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); }
        else { await page.mouse.move(c.x, c.y + c.h * .3); await page.mouse.down(); await page.waitForTimeout(3000); await page.mouse.up(); }
        o.dig = stat(await rec); o.mined = (await get(page)).mined;
        o.heapDug = await heap();
        const t = await page.evaluate(() => { const t0 = performance.now(); window.__sandstarDebug.save(); return performance.now() - t0; });
        o.saveMs = t; o.saveChars = await page.evaluate(() => Math.max(...Object.keys(localStorage).filter(k => k.startsWith('sandstar-p1-world')).map(k => localStorage.getItem(k).length)));
        o.mesh = await mesh(page);
        return o;
      });
    }
    for (const mode of ['pc', 'm390']) {
      const b = r[mode].base, m = r[mode].mesh, ft = x => `${r2(x.avg)} ms avg, ${r2(x.p95)} ms p95, ${r2(x.worst)} ms worst`;
      note('perf', `${mode}: frame time standing still`, `tile build ${ft(b.idle)}; mesh ${ft(m.idle)}`);
      check('perf', `${mode}: frame time while digging with the pad stays within a quarter of the tile build`, m.dig.avg <= b.dig.avg * 1.25 + .5, `tile build ${ft(b.dig)} (${b.mined} tiles); mesh ${ft(m.dig)} (${m.mined} tiles)`);
      note('perf', `${mode}: JS heap`, `tile build ${r2(b.heapIdle)} MB idle, ${r2(b.heapDug)} MB after the dig; mesh ${r2(m.heapIdle)} MB idle, ${r2(m.heapDug)} MB after the dig`);
      note('perf', `${mode}: save`, `tile build ${b.saveChars} chars in ${r2(b.saveMs)} ms; mesh ${m.saveChars} chars in ${r2(m.saveMs)} ms (surface field ${m.mesh.savedBytes} chars)`);
      note('perf', `${mode}: chunk pictures`, `${m.mesh.stats.rasters} painted, ${r2(m.mesh.stats.rasterMs / Math.max(1, m.mesh.stats.rasters))} ms each on average, ${m.mesh.pictures} kept`);
      check('perf', `${mode}: no page errors`, b.problems.length === 0 && m.problems.length === 0, j(m.problems.slice(0, 3)));
    }
  },
};

(async () => {
  const browser = await lib.chromium.launch();
  for (const [name, fn] of Object.entries(SECTIONS)) {
    if (only && !only.includes(name)) continue;
    try { await fn(browser); } catch (e) { check(name, 'section ran to the end', false, String(e && e.stack || e).split('\n').slice(0, 4).join(' | ')); }
  }
  await browser.close();
  const pass = results.filter(r => r.ok === true).length, fail = results.filter(r => r.ok === false).length;
  say(`\n${pass} passed, ${fail} failed, ${results.filter(r => r.ok === null).length} notes`);
  const tag = only ? only.join('-') : 'all';
  fs.writeFileSync(path.join(out, `review-${tag}.json`), JSON.stringify(results, null, 1));
  fs.writeFileSync(path.join(out, `review-${tag}.log`), lines.join('\n') + '\n');
  process.exitCode = fail ? 1 : 0;
})().catch(e => { console.error(e); process.exitCode = 1; });
