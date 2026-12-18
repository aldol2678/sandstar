const { chromium, devices } = require('playwright');
const { newWorld } = require('../../farm-cooking-b/qa/lib.cjs');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const [url,out,mode]=process.argv.slice(2);
if(new URL(url).hostname!=='127.0.0.1')throw Error('local only');
fs.mkdirSync(out,{recursive:true});
const mobile=mode!=='pc',cpu=mode==='cpu';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader',...(cpu?['--disable-webgl']:[])]});
 try{
  const c=await b.newContext({...(mobile?devices['iPhone 13']:{}),viewport:mobile?{width:390,height:844}:{width:1280,height:800},serviceWorkers:'block',reducedMotion:'reduce'});
  const p=await c.newPage(),errors=[],assets=new Map(),audio=new Map();p.on('pageerror',e=>errors.push(e.message));
  const shot=options=>process.env.NO_SHOTS?Promise.resolve():p.screenshot({...options,timeout:65000});
  p.on('response',r=>{if(r.url().includes('/fishing-s1/')){const key=r.url().split('/').pop(),target=key.endsWith('.mp3')?audio:assets;target.set(key,[r.status(),r.headers()['content-type']]);}});
  await p.addInitScript(()=>{
   const orig=CanvasRenderingContext2D.prototype.drawImage;
   window.fishQaDraw={};
   CanvasRenderingContext2D.prototype.drawImage=function(img,...args){
    if(this.canvas.id==='riverCanvas'&&img.src?.includes('/fishing-s1/')){
     const key=img.src.split('/').pop(),transform=this.getTransform();
     window.fishQaDraw[key]={args,a:transform.a,d:transform.d,e:transform.e,f:transform.f};
    }
    return orig.call(this,img,...args);
   };
  });
  // Root HTML only: supply craft material, and a deterministic existing fight state for screenshot.
  // Ordinary inputs still open the map/spot and cast. This does not exercise catch rewards.
  await p.route(url,async route=>{
   const r=await route.fetch(),body=await r.text(),anchor='window.__sandstarRiver=Object.freeze({';
   assert.equal(body.split(anchor).length,2);
   await route.fulfill({response:r,body:body.replace(anchor,`window.__fishQaSfx=(on)=>{setSoundEnabled(on);fwAmbientSync();};window.__fishQaAudioInfo=()=>({loop:fwAmbient.node?.loop??false,sec:fwAmbient.node?.buffer?.duration??0,ctx:sfxState.ctx?.state});window.__fishQaAim=()=>[ssRiverAim,ssRiverAim===null?null:ssRiverValidX(ssRiverAim)];window.__fishQaWood=()=>{game.inv.wood=3;};window.__fishQaFight=()=>ssRiverStartFight({fish:'perch',spot:ssRiver.spot,size:280,progress:42},false);\n`+anchor)});
  });
  await p.goto(url,{waitUntil:'domcontentloaded'});
  await newWorld(p,'515151');
  await p.evaluate(()=>window.__sandstarTown25D.move(18,-.5));
  await p.locator('#town25dAction').click();
  await p.waitForFunction(()=>window.__sandstarWorldLoadingM25B.ready('fishing_01')&&!window.__sandstarWorldLoadingM25B.state().busy,null,{timeout:45000});
  await p.evaluate(()=>window.__fishQaWood());
  const st=()=>p.evaluate(()=>window.__sandstarFishingWorld.state());
  assert.equal((await st()).renderer,cpu?'cpu':'three');
  if(!cpu){
    const s=await st();
    if(['v2','v3','v4'].includes(process.env.EXPECT_SCENERY))assert.equal(s.cBankTriangles,700,'inline Meshy model actually used');
    if(['v3','v4'].includes(process.env.EXPECT_SCENERY)){
     for(const [key,copies] of [['shore-bank',8],['pier-trestle',3]]){
      assert.equal(s.scenery[key]?.copies,copies);
      assert.ok(s.scenery[key].triangles>=100&&s.scenery[key].triangles<=1200);
     }
     if(process.env.EXPECT_SCENERY==='v4')assert.equal(s.scenery.seams?.copies,24);
     await shot({path:`${out}/${mode}-shore-entry.png`,scale:'css'});
    }
   }
  const top=await p.locator('#fishWorldGuide').boundingBox();
  const header=await p.locator('#fishWorldRoot .farm-world-header').boundingBox();
  assert.ok(header.y+header.height<=top.y+1,'header and guide do not overlap');
  await p.locator('#fishMapToggle').click();
  await p.locator('#fishMap[open]').waitFor();
  const before=(await st()).player;
  await p.locator('[data-fish-map=C]').click();
  assert.deepEqual((await st()).player,before,'map does not teleport');
  assert.match(await p.locator('#fishMapHint').textContent(),/거품/);
  const overflow=await p.locator('#fishMap').evaluate(x=>x.scrollWidth>x.clientWidth+1);
  assert.equal(overflow,false);
  if(process.env.EXPECT_SCENERY==='v4'){
   const motifs=await p.locator('#fishMapSvg [data-marker] path').evaluateAll(p=>p.map(n=>n.getAttribute('d')));
   assert.equal(new Set(motifs).size,3,'three different spot icons');
   assert.equal(await p.locator('.fish-map-picks button svg').count(),3);
  }
  await shot({path:`${out}/${mode}-map.png`,scale:'css'});
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('#fishMap[open]').count(),0);
  await p.locator('#fishDirection').waitFor({state:'visible'});
  assert.match(await p.locator('#fishDirection').textContent(),/C 좁은 물살/);
  if(process.env.CHECK_GUIDE==='1'){
   await sleep(9500); // Longer than the old 8.5-second automatic cutoff.
   assert.ok(await p.locator('#fishDirection').isVisible(),'guide persists despite pausing in place');
   await p.locator('#fishMapToggle').click();
   assert.ok(await p.locator('#fishMapGuideOff').isVisible(),'cancel is offered for an active guide');
   assert.equal(await p.locator('#fishMap').evaluate(x=>x.scrollWidth>x.clientWidth+1),false);
   await p.locator('#fishMapGuideOff').click();
   await p.locator('#fishMapClose').click();
   await p.locator('#fishDirection').waitFor({state:'hidden'});
   await p.locator('#fishMapToggle').click();
   await p.locator('[data-fish-map=C]').click();
   await p.locator('#fishMapClose').click();
   await p.locator('#fishDirection').waitFor({state:'visible'});
  }
  async function walk(points){
   if(mobile){const [x,y]=points.at(-1);assert.equal(await p.evaluate(([a,b])=>window.__sandstarFishingWorld.testMove(a,b),[x,y]),true);return;}
   for(const [tx,ty] of points){
    let ok=false;
    for(let i=0;i<100;i++){
     const s=await st(),dx=tx-s.player.x,dy=ty-s.player.y;
     if(Math.abs(dx)<=.30&&Math.abs(dy)<=.27){ok=true;break;}
     const cu=Math.cos(s.yaw),su=Math.sin(s.yaw),ix=dx*cu-dy*su,iy=dx*su+dy*cu;
     const max=Math.max(Math.abs(ix),Math.abs(iy)),keys=[];
     if(Math.abs(ix)/max>.38)keys.push(ix>0?'ArrowRight':'ArrowLeft');
     if(Math.abs(iy)/max>.38)keys.push(iy>0?'ArrowDown':'ArrowUp');
     for(const k of keys)await p.keyboard.down(k);
     await sleep(Math.max(32,Math.min(190,Math.hypot(dx,dy)*150)));
     for(const k of keys)await p.keyboard.up(k);
    }
    assert.ok(ok,`walked to ${tx},${ty}`);
   }
  }
  const point={A:[[12.4,11],[12.6,15.2]],B:[[12.4,15.2],[12.4,8],[19.2,8]],C:[[12.6,8],[12.6,19.7],[22.6,19.7]]};
  const heights={};
  for(const spot of ['A','B','C']){
   await walk(point[spot]);
   assert.equal((await st()).nearSpot,spot);
   if(process.env.CHECK_GUIDE==='1'&&spot==='C'){
    await p.locator('#fishDirection').waitFor({state:'hidden'});
    await p.locator('#fishMapToggle').click();
    assert.equal(await p.locator('#fishMapGuideOff').isVisible(),false,'arrival clears the guide, not only hides it');
    await p.locator('#fishMapClose').click();
    console.log('PASS',mode,'persistent guide, cancellation, and arrival');
   }
   if(spot==='B'){
    await p.locator('#fishMapToggle').click();
    await p.locator('[data-fish-map=C]').click();
    const path=await p.locator('#fishMapSvg polyline').getAttribute('points');
    const [head,dock,turn]=path.split(' ').map(e=>e.split(',').map(Number));
    assert.ok(head[0]>197&&dock[0]<140&&turn[1]>190,'route starts at current dock and returns by west bank');
    await p.locator('#fishMapClose').click();
    await p.locator('#fishDirection').waitFor({state:'visible'});
    await shot({path:`${out}/${mode}-go-c-from-b.png`,scale:'css'});
   }
   if(spot!=='A'||['v3','v4'].includes(process.env.EXPECT_SCENERY))await shot({path:`${out}/${mode}-${spot}-world.png`,scale:'css'});
   await p.evaluate(()=>{window.fishQaDraw={};});
   await p.locator('#fishWorldAction').click();
   await p.locator('#riverCanvas').waitFor({state:'visible'});
   assert.equal(await p.evaluate(()=>window.__sandstarRiver.state().spot),spot);
   if(process.env.EXPECT_SCENERY==='v4'){
    if(spot==='A'){assert.equal(audio.size,0,'A remains unchanged');}
    else{
     const ready=k=>window.__sandstarFishingWorld.state().ambient.active===k;
     await p.waitForFunction(ready,spot,{timeout:18000});
     const x=await p.evaluate(()=>window.__fishQaAudioInfo());
     assert.ok(x.loop&&x.sec>11.7&&x.sec<12.1&&x.ctx==='running',JSON.stringify(x));
     if(spot==='B'){
      await p.evaluate(()=>window.__fishQaSfx(false));await p.waitForFunction(ready,'');
      await p.evaluate(()=>window.__fishQaSfx(true));await p.waitForFunction(ready,spot);
     }
    }
   }
   const needed={A:['front-bank'],B:['b-dock-foreground','b-deep-shelf'],C:['c-rock-foreground','c-shallow-gravel','c-current-foam']}[spot];
   await p.waitForFunction(need=>need.every(k=>window.fishQaDraw[k+'.webp'])&&window.fishQaDraw['angler-atlas.webp'],needed,{timeout:12000});
   if(spot==='A')await p.locator('[data-river=craft]').click();
   const idle=await p.evaluate(()=>{
    const {args,d,f}=window.fishQaDraw['angler-atlas.webp'];
    return {height:args.at(-1)*d,foot:(args[5]+241*args[7]/256)*d+f,surface:window.__sandstarRiver.state().surface};
   });
   heights[spot]=idle.height;
   // Check the overlay image's authored foot datum maps exactly onto the shared wait-pose pivot.
   if(spot!=='A'){
    const layer=await p.evaluate(k=>window.fishQaDraw[k+'.webp'],needed[0]);
    const foot=(layer.args[1]+(spot==='B'?24:27))*layer.d+layer.f;
    assert.ok(Math.abs(foot-idle.foot)<=1.1,`ledge/pose alignment ${spot} ${foot} vs ${idle.foot}`);
   }
   const box=await p.locator('#riverCanvas').boundingBox();
   if(spot==='C'&&!mobile){
    await p.mouse.move(box.x+box.width*.63,box.y+box.height*.44);
    const [request,valid]=await p.evaluate(()=>window.__fishQaAim());
    assert.ok(Number.isFinite(request)&&Number.isFinite(valid),'aim shows a valid projected landing');
    await shot({path:`${out}/${mode}-C-aim.png`,scale:'css'});
   }
   if(spot==='C'&&mobile)await shot({path:`${out}/${mode}-C-aim.png`,scale:'css'});
   if(mobile)await p.touchscreen.tap(box.x+box.width*.64,box.y+box.height*.42);else await p.mouse.click(box.x+box.width*.64,box.y+box.height*.42);
   await p.waitForFunction(()=>window.__sandstarRiver.state().phase==='lure'&&window.fishQaDraw['bobber-32.webp']);
   await shot({path:`${out}/${mode}-${spot}-lure.png`,scale:'css'});
   if(spot!=='A'){
    await p.evaluate(()=>window.__fishQaFight());
    await p.waitForFunction(()=>window.__sandstarRiver.state().phase==='fight');
    await shot({path:`${out}/${mode}-${spot}-fight-fixture.png`,scale:'css'});
    await p.locator('#riverExit').click();
    await p.locator('[data-river=letgo]').click();
    if(await p.locator('#riverOverlay').isVisible())await p.locator('#riverExit').click();
   }else await p.locator('#riverExit').click();
   await p.locator('#riverOverlay').waitFor({state:'hidden'});
   console.log('PASS',mode,spot,'world→art→ordinary cast',idle);
  }
  assert.ok(Math.max(...Object.values(heights))-Math.min(...Object.values(heights))<1.1,JSON.stringify(heights));
  assert.deepEqual(errors,[]);
  for(const [name,result] of assets)assert.deepEqual(result,[200,'image/webp'],name);
  if(process.env.EXPECT_SCENERY==='v4'){
   assert.deepEqual([...audio.keys()].sort(),['b.mp3','c.mp3']);
   for(const [name,result] of audio)assert.deepEqual(result,[200,'audio/mpeg'],name);
   if(mobile)await p.evaluate(()=>window.__sandstarFishingWorld.testMove(12.6,15.2));
   else await walk([[12.6,19.7],[12.6,15.2]]);
   await p.waitForFunction(()=>window.__sandstarFishingWorld.state().ambient.active==='');
   console.log('PASS',mode,'audio decode, looping, B mute/resume, C replacement, and silence away');
  }
  console.log('PASS',mode,'same atlas height, no input/navigation regressions; asset MIME checks',assets.size);
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
