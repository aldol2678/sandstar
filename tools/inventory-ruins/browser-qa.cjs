const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
(async()=>{const source=fs.readFileSync(path.join(process.env.REVIEW_DIR,'index.html'),'utf8');const hook=`window.__qaDial={
 fixtureInventory:()=>{game.inv.copper=3;game.unlockedTools=[...new Set([...game.unlockedTools,'pickaxe','drill'])];game.tool='drill';inventoryMenu();},
 equipment:()=>({tool:game.tool,copper:game.inv.copper,save:JSON.parse(localStorage.getItem(SAVE_KEY)).tool}),
 boot:()=>({mode:ssRegion,active:town25dActive,seed:game.seed,key:SAVE_KEY}),
 town:()=>town25dActive&&!archWorldActive,
 moveReady:()=>!m25bBusy&&!paused,
 start:()=>{town25dPlayer.x=ruinsPassage.townX;town25dPlayer.z=ruinsPassage.townZ+.6;},
 arrival:()=>({x:archPlayer.x,z:archPlayer.z,statue:archThree.glbGroup.children.length,scene:archThree.scene.children.length}),
 near:()=>{archPlayer={x:3.55,z:.02};archYaw=0;archWorldRefreshHud();},
 snap:()=>({x:archPlayer.x,z:archPlayer.z,inv:JSON.stringify(game.inv),story:JSON.stringify(game.storyM1),entries:game.archWorldV1.entryCount}),
 roaming:()=>{const rig=archThree.scene.getObjectByName('sandstar-ruins-hero');if(!rig)return null;
  const {x,z}=archPlayer;return {visible:rig.visible&&!archThree.playerGroup.visible,aligned:Math.hypot(rig.position.x-x,rig.position.z-z)<.002&&Math.abs(rig.position.y-ruinsWalkFloor(x,z,false))<.002};},
 foot:()=>{archPlayer={x:0,z:2.8};archYaw=0;archWorldRefreshHud();},
 overview:()=>{archPlayer={x:0,z:-1.2};archYaw=-.14;archWorldRefreshHud();},
 draw:()=>{archWorldDraw();const d=archRoot.dataset;return {contact:d.dialContact==='true',turn:+d.dialTurns,error:+d.dialError,water:d.waterRoute,rig:archThree.playerGroup.visible===false,x:archPlayer.x,z:archPlayer.z};},
 pass:()=>ruinsAlcove.blocked(2.58,-7.55),
 position:(x,z,yaw=0)=>{archPlayer={x,z};archYaw=yaw;archWorldRefreshHud();},
 rewards:()=>({opened:!!game.archWorldV1.starVeinOpened,fragment:!!game.archWorldV1.starVeinFragment,stored:JSON.parse(localStorage.getItem(SAVE_KEY)).archWorldV1,story:JSON.stringify(game.storyM1),inv:JSON.stringify(Object.fromEntries(Object.entries(game.inv).filter(x=>x[1]!==0).sort())),coins:game.coins}),
 exit:()=>{archPlayer={x:0,z:ruinsPassage.archZ-.6};archYaw=0;},
 isolated:()=>SAVE_KEY.endsWith(':inventory-ruins-review-v1')&&!localStorage.getItem('sandstar-p1-world-v1:official-m25d')
};`;
const html=source.replace('const sandDial=(()=>{',hook+'\nconst sandDial=(()=>{');const server=http.createServer((q,r)=>{
 const u=new URL(q.url,'http://localhost');
 if(u.pathname==='/'){r.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return r.end(html);}
 if(u.pathname==='/inventory-board.html'){
  r.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
  return fs.createReadStream(path.join(process.env.REVIEW_DIR,'inventory-board.html')).pipe(r);
 }
 r.writeHead(404);r.end();
});await new Promise(r=>server.listen(0,'127.0.0.1',r));
let b;try{const base='http://127.0.0.1:'+server.address().port;
 b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const cases=process.env.CASES==='mobile'?[[390,true]]:process.env.CASES==='pc'?[[1024,false]]:[[1024,false],[390,true]];
 for(const [w,touch] of cases){
 const c=await b.newContext({viewport:{width:w,height:touch?844:720},deviceScaleFactor:1,hasTouch:touch,isMobile:touch,serviceWorkers:'block',reducedMotion:process.env.QUICK?'reduce':'no-preference'});
 const p=await c.newPage(),errors=[];
 p.setDefaultTimeout(28000);p.on('pageerror',e=>{errors.push(e.message);console.log('pageerror:',e.message)});await p.route('**/*',r=>r.request().url().startsWith(base)||/^(blob:|data:)/.test(r.request().url())?r.continue():r.abort());
 await p.goto(base,{waitUntil:'domcontentloaded',timeout:45000});
 console.log('DOM',w,await p.title());await p.locator('#ssNew').click({timeout:12000});console.log('Clicked new',w);await p.locator('#ssConfirmCreate').click({timeout:16000});console.log('Clicked create',w);await p.locator('#startScreen:not(.visible)').waitFor({state:'attached'});
 console.log(w,'title → new world',await p.evaluate(()=>__qaDial.boot()));
 if(process.env.BASE)continue;
 await p.waitForFunction(()=>__qaDial.town());
 await p.evaluate(()=>__qaDial.fixtureInventory());
 const f=p.frameLocator('#ss3DBoard');
 await f.locator('#keyboard [data-key=material]').waitFor({state:'attached'});
 await f.locator('#keyboard [data-key=material]').press('Enter');
 await f.locator('#keyboard button').filter({hasText:'구리 광석'}).press('Enter');
 assert.equal(await f.locator('#name').innerText(),'구리 광석');
 assert.equal(await f.locator('#kind').innerText(),'보유 ×3');
 await f.locator('#keyboard [data-key=gear]').press('Enter');
 await f.locator('#keyboard button').filter({hasText:'곡괭이'}).press('Enter');
 if(touch)await f.locator('#equip').tap();else await f.locator('#equip').click();
 assert.deepEqual(await p.evaluate(()=>__qaDial.equipment()),{tool:'pickaxe',copper:3,save:'pickaxe'});
 await f.locator('#close').click();
 assert.equal(await p.locator('#ss3DBoard').count(),0);
 await p.waitForFunction(()=>__qaDial.moveReady());
 console.log(w,'PASS: inventory cards, real gear action, existing save transaction.');

 // Position only: the existing stairs perform the real village↔ruins transitions.
 await p.evaluate(()=>__qaDial.start());
 await p.keyboard.down('w');await p.locator('#archWorldRoot:not([hidden])').waitFor({timeout:20000});await p.keyboard.up('w');
 await p.locator('#archWorldRoot[data-dial-ready="yes"]').waitFor({timeout:25000});
 let initial=await p.evaluate(()=>__qaDial.arrival());assert(initial.z>14);assert(initial.scene>5);
 console.log(w,'original stairs entered',initial);
 await p.locator('#archWorldRoot[data-dungeon="ready"]').waitFor({timeout:24000});
 await p.waitForFunction(()=>__qaDial.moveReady());
 await p.waitForFunction(()=>{const r=__qaDial.roaming();return r?.visible&&r.aligned;});
 await p.evaluate(()=>__qaDial.foot());
 await p.keyboard.down('w');await p.waitForFunction(()=>__qaDial.snap().z<.58,{},{timeout:20000});await p.keyboard.up('w');
 await p.waitForFunction(()=>{const r=__qaDial.roaming();return r?.visible&&r.aligned;});
 await p.screenshot({path:w+'-entrance.png'});
 assert(await p.evaluate(()=>__qaDial.pass()));
 await p.evaluate(()=>__qaDial.near());
 const a=p.locator('#archWorldAction');await a.waitFor({state:'visible'});assert.equal(await a.innerText(),'회전판 돌리기');assert(await a.isEnabled());
 const pre=await p.evaluate(()=>__qaDial.snap());
 for(let n=1;n<=3;n++){
  if(process.env.QUICK){
   if(touch)await a.tap();else await p.keyboard.press('e');
   await p.locator('#archWorldRoot[data-dial-turns="'+n+'"][data-water-route="'+(n===3?'north':'dry')+'"]').waitFor();
   continue;
  }
  await p.evaluate(()=>{const real=performance.now.bind(performance);const start=real();window.clockAudit={now:start,start};Object.defineProperty(performance,'now',{configurable:true,value:()=>window.clockAudit.now});});
  if(touch)await a.tap();else await p.keyboard.press('e');
  const got=[];
  for(const t of [0,370,800,1040,1160,1300,1550,1960,2450]){
   const d=await p.evaluate(t=>new Promise(resolve=>{clockAudit.now=clockAudit.start+t;const s=__qaDial.draw();requestAnimationFrame(()=>resolve(s));}),t);got.push(d);
   if(n===1&&t===1160)await p.screenshot({path:w+'-dial.png'});
  }
  assert(got.some(x=>x.contact&&x.turn>n-1+.015&&x.turn<n-.01&&x.error<.026),JSON.stringify(got));
  assert(got.filter(x=>x.turn>n-1+.003&&x.turn<n-.003).every(x=>x.contact&&x.error<.026),JSON.stringify(got));
  assert(got.some(x=>x.rig&&x.turn===n-1&&!x.contact));assert.equal(got.at(-1).turn,n);assert.equal(got.at(-1).rig,true);assert(await p.evaluate(()=>__qaDial.roaming()?.aligned));
  assert.equal(got.at(-1).water,n===3?'north':'dry');
  await p.evaluate(()=>{delete performance.now;});
 }
 await p.evaluate(()=>__qaDial.overview());await p.screenshot({path:w+'-water.png'});
 await p.evaluate(()=>__qaDial.near());
 const post=await p.evaluate(()=>__qaDial.snap());assert.deepEqual(post,pre);
 await p.locator('#archWorldRoot[data-alcove="open"]').waitFor();assert(!await p.evaluate(()=>__qaDial.pass()));
 await p.evaluate(()=>__qaDial.position(1.70,-7.55));await p.screenshot({path:w+'-door.png'});
 // Cross the real doorway with the normal wall and door collision checks.
 const move=async(key,distance)=>{
  if(!touch){await p.keyboard.down(key);await p.waitForFunction(d=>__qaDial.snap().x>d,distance);await p.keyboard.up(key);return;}
  const cdp=await c.newCDPSession(p),r=await p.locator('#ruinsWalkPad').boundingBox(),x=r.x+r.width*.84,y=r.y+r.height*.50;
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
  try{await p.waitForFunction(d=>__qaDial.snap().x>d,distance);}finally{await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await cdp.detach();}
 };
 await move('d',4.1);
 await p.waitForFunction(()=>document.querySelector('#archWorldAction').textContent==='도면 조각 살피기');
 await p.screenshot({path:w+'-paper.png'});
 const before=await p.evaluate(()=>__qaDial.rewards());assert(before.opened);assert(!before.fragment);
 if(touch)await a.tap();else await p.keyboard.press('e');
 await p.locator('#archFragmentNote').waitFor({state:'visible'});
 await p.screenshot({path:w+'-fragment.png'});
 let result=await p.evaluate(()=>__qaDial.rewards());assert(result.fragment&&result.stored.starVeinFragment);assert.equal(result.inv,before.inv);assert.equal(result.story,before.story);assert.equal(result.coins,before.coins);
 await p.locator('#archFragmentClose').click();assert(await p.locator('#archFragmentNote').isHidden());
 if(touch)await a.tap();else await p.keyboard.press('e');
 assert.deepEqual(await p.evaluate(()=>__qaDial.rewards()),result);
 // Application reload is not a fake in-memory reset.
 await p.reload({waitUntil:'domcontentloaded',timeout:45000});
 await p.locator('#ssContinue').click();
 await p.locator('#archWorldRoot[data-alcove="open"][data-fragment="recorded"]:not([hidden])').waitFor();
 result=await p.evaluate(()=>__qaDial.rewards());assert(result.fragment&&result.stored.starVeinFragment);assert.equal(result.inv,before.inv);assert.equal(result.coins,before.coins);
 await p.locator('#archFragmentJournal').click();await p.locator('#archFragmentNote').waitFor({state:'visible'});await p.locator('#archFragmentClose').click();
 console.log(w,'PASS: sealed → channel lit → real collision-aware doorway traversal → one journal entry → reload, no inventory / coin changes.');
 await p.evaluate(()=>{delete performance.now;__qaDial.exit();});
 await p.keyboard.down('s');await p.locator('#archWorldRoot[hidden]').waitFor({state:'attached',timeout:22000});await p.keyboard.up('s');
 await p.waitForFunction(()=>__qaDial.town());
 assert(await p.evaluate(()=>__qaDial.isolated()));
 assert.deepEqual(errors,[]);
 console.log(w,'PASS: village stairs → original 3D map → '+(touch?'touch':'keyboard')+' dial, 3 synced quarter-turns, north route dry/dry/lit, unchanged inventory/story/position, actual stairs return, save isolated.');

 await c.close();
 }
}finally{if(b)await b.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1});
