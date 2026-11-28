// Exercise the shared joystick while a second finger rotates the actual ruins camera.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { newWorld, continueWorld } = require('../farm-cooking-b/qa/lib.cjs');

async function verify(browser, url, mobile, baseline) {
 const context = await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1280,height:800},
  hasTouch:mobile,isMobile:mobile,serviceWorkers:'block'});
 try {
  const page=await context.newPage(), errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(url,{timeout:90000}); await newWorld(page);
  const cdp = mobile && await context.newCDPSession(page);
  const pad = await page.locator('#ruinsWalkPad').boundingBox();
  const stick = (x,y) => ({id:1,x:pad.x+pad.width*(.5+.34*x),y:pad.y+pad.height*(.5+.34*y)});
  const touch = (type,touchPoints) => cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
  let held=null;
  const keys={up:'ArrowUp',down:'ArrowDown',right:'ArrowRight',left:'ArrowLeft'};
  const directions={up:[0,-1],down:[0,1],right:[1,0],left:[-1,0]};
  async function press(dir) {
   held=dir;
   if (mobile) await touch('touchStart',[stick(...directions[dir])]);
   else await page.keyboard.down(keys[dir]);
  }
  async function release() {
   if (mobile) await touch('touchEnd',[]);
   else await page.keyboard.up(keys[held]);
   held=null;
  }
  const state=()=>page.evaluate(()=>window.__sandstarArchWorld.state());
  const move=async(x,z)=>assert.ok(await page.evaluate(([x,z])=>window.__sandstarArchWorld.testMove(x,z),[x,z]));
  async function wait(fn,arg) {
   try { await page.waitForFunction(fn,arg,{timeout:55000}); }
   catch(error) { console.error('World at timeout',await state(),await page.evaluate(()=>window.__sandstarTown25D.state().position),String(fn),arg); throw error; }
  }
  async function drag(radians) {
   const delta=-radians/.007, count=Math.ceil(Math.abs(delta)/(mobile?210:440));
   const dx=delta/count;
   for(let i=0;i<count;i++) {
    const x=mobile?(dx<0?300:90):600,y=mobile?365:350;
    if(mobile) {
     const base=held?[stick(...directions[held])]:[];
     const camera=position=>({id:2,x:position,y});
     await touch('touchStart',[...base,camera(x)]);
     for(let j=1;j<=4;j++) await touch('touchMove',[...base,camera(x+dx*j/4)]);
     await touch('touchEnd',[camera(x+dx)]);
    } else {
     await page.mouse.move(x,y); await page.mouse.down();
     await page.mouse.move(x+dx,y,{steps:4}); await page.mouse.up();
    }
   }
  }
  const stable = world=>wait(world=>!window.__sandstarWorldLoadingM25B.state().busy &&
    (world==='ruins'?window.__sandstarArchWorld.state().active:(!window.__sandstarArchWorld.state().active && window.__sandstarTown25D.state().active
      && window.__sandstarM1.state().region==='village_hub_01')),world);
  const lane=baseline?0:1.20;
  assert.ok(await page.evaluate(x=>window.__sandstarTown25D.move(17+x,-10.65),lane));
  await press('up'); await stable('ruins'); await release();
  assert.ok(Math.abs((await state()).player.x-lane)<.08);
  await move(0,11);
  const yaw=(await state()).yaw;
  await press('up');
  await wait(()=>window.__sandstarArchWorld.state().player.z<10.75);
  await drag(Math.PI);
  await move(0,12);
  const turned=await state();
  assert.ok(Math.cos(turned.yaw-yaw)<-.99,'screen drag must actually reverse the camera');
  await wait(before=>Math.abs(window.__sandstarArchWorld.state().player.z-before)>.35,turned.player.z);
  const result=await state(); await release();
  console.log('Held forward after 180° rotation, Δz',+(result.player.z-turned.player.z).toFixed(2));
  if(baseline) {assert.ok(result.player.z<turned.player.z,'original stair-direction bug'); return;}
  assert.ok(result.player.z>turned.player.z,'forward must immediately turn with the camera');
  await drag(-Math.PI/2);
  await move(.65,12);
  const quarter=await state();
  await press('up'); await wait(x=>window.__sandstarArchWorld.state().player.x<x-.3,quarter.player.x); await release();
  await move(0,12);
  const strafing=await state();
  await press('right'); await wait(z=>window.__sandstarArchWorld.state().player.z<z-.3,strafing.player.z); await release();

  // Check the rail stops sideways motion, then walk the outer lane the full length.
  await page.evaluate(()=>window.__sandstarArchWorld.setYaw(0)); await move(1.2,9);
  await press('right');
  await wait(()=>window.__sandstarArchWorld.state().player.x>1.32);
  await page.waitForTimeout(450); await release();
  const edge=(await state()).player.x;
  assert.ok(edge<=1.5 && edge>1.32,'wall should stop the player at the enlarged tread edge');
  await move(-1.2,15.15);
  await press('up'); await wait(()=>window.__sandstarArchWorld.state().player.z<.9); await release();
  const foot=await state(); assert.ok(Math.abs(foot.player.x+1.2)<.15);
  await drag(Math.PI);
  if(process.env.RUINS_SCREENSHOT && mobile) await page.screenshot({path:process.env.RUINS_SCREENSHOT});
  await press('up');
  await stable('town');
  const landing=await page.evaluate(()=>window.__sandstarTown25D.state().position);
  const exit=await state();
  console.log('Exit and landing',exit.player,landing,'yaw',exit.yaw);
  assert.ok(Math.abs(exit.player.x+1.2)<.28 && Math.abs(landing.x-(17+exit.player.x))<.05,'preserve the side lane on exit');
  await page.waitForTimeout(750);
  assert.ok(!((await state()).active),'held forward must not bounce back into the ruins');
  await release();
  await press('up'); await stable('ruins'); await release();
  assert.ok(Math.abs((await state()).player.x-exit.player.x)<.08,'same input must work again after release');
  const fixture=await page.evaluate(()=>({key:window.__sandstarM1.state().saveKey,save:window.__sandstarCharacter.snapshot()}));
  fixture.save.archWorldV1.position={x:1.85,z:10};
  await page.addInitScript(({key,save})=>{if(!sessionStorage.getItem('old-stair-save')){
   localStorage.setItem(key,JSON.stringify(save));sessionStorage.setItem('old-stair-save','1');
  }},fixture);
  await page.reload(); await continueWorld(page); await stable('ruins');
  const restored=(await state()).player;
  assert.ok(Math.abs(restored.z-10)<.05 && restored.x>1.3 && restored.x<1.49,'old save should resume next to the rail on the same step');
  await press('down'); await wait(z=>window.__sandstarArchWorld.state().player.z>z+.25,restored.z); await release();
  assert.deepEqual(errors,[]);
  console.log(mobile?'390×844 two-finger PASS':'1280×800 keyboard and mouse PASS');
 } finally { await context.close(); }
}

(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox','--enable-unsafe-swiftshader']});
 try {
  const baseline=process.argv.includes('--baseline');
  for(const mobile of baseline?[false]:process.argv.includes('--mobile')?[true]:[false,true]) await verify(browser,process.argv[2],mobile,baseline);
 } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
