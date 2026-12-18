/* SANDSTAR mining mesh 2026-12-18 (mining-mesh-20261218): continuous density terrain for the mine.
   Tile ids, rewards, the save key and game.edits stay as they are: a tile is still removed from
   game.edits when less than half of it is left, and the dug surface is kept in game.meshMineV1. */
const MESH_KINDS=new Set(['dirt','grass','stone','sand','snow','orecoal','copper','iron','crystal','titanium','starshard','amber','opal','relic']);
const MESH_TEX=16,MESH_BREAK_FRAC=.5,MESH_STEP_UP=.5,MESH_HEAD_SLIP=.2,MESH_SLOPE_UP=.09;
// gain .5: a vertex opens when half its density is gone, so half the rate makes a tile aimed at
// its centre last as long as its tile HP did. Pad digging bites MESH_PAD_BITE ahead of the rock
// face so that a shaft still advances about one tile per tile-HP.
const MESH_TOOL={pickaxe:{R:.72,inner:.45,gain:.5},drill:{R:.5,inner:.6,gain:.45},hammer:{R:1,inner:.3,gain:.5}};
const MESH_PAD_BITE=.55,MESH_PAD_DRILL_R=.68,MESH_PAD_DRILL_GAIN=1.3,MESH_TAP=.18,MESH_REACH_SLACK=.1; // the pointer reaches as far as a tile centre did
let meshEnabled=!/[?&]mesh=0(&|$)/.test(location.search);
let meshCore=null,meshSeedBound=null,meshId='',meshRev=0,meshSaveDirty=false,meshSaveSkipped=false;
let meshPtr=null,meshStroke=null,meshFxTimer=0,meshBreakingKey=null,meshWire=false,meshArtState=-1;
let meshCrack={stage:0,at:-1e9},meshStats={carves:0,breaks:0,rasters:0,rasterMs:0,slivers:0,unstuck:0,lastAim:null};
const meshPictures=new Map(),meshTexelCache=new Map(),meshArtTexels=new Map();
let meshBufD=null,meshBufDmg=null;

function meshNormalizeSave(raw){
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||raw.v!==1||typeof raw.id!=='string'||raw.id.length>40||typeof raw.o!=='string'||raw.o.length>3e6)return undefined;
 return {v:1,id:raw.id,rev:Number.isSafeInteger(raw.rev)&&raw.rev>=0?raw.rev:0,o:raw.o};
}
function meshTileCode(x,y){
 if(x<0||x>=WW||y>=WH)return 2;if(y<0)return 0;
 const t=tile(x,y);if(!t)return 0;
 if(MESH_KINDS.has(t)&&stationGeneratedTile(x,y)===undefined)return 1;
 return solid(t)?2:0;
}
function meshCarvable(x,y,t){return !!t&&MESH_KINDS.has(t)&&stationGeneratedTile(x,y)===undefined;}
// Walking surface and anything touching a fixed square tile stays straight.
function meshTileAmp(x,y){
 if(x<1||x>=WW-1||y<1||y>=WH-6)return 0;
 const top=terrain(x);if(y<=top)return 0;
 for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
  if(stationGeneratedTile(x+dx,y+dy)!==undefined)return 0;
  const t=tile(x+dx,y+dy);if(t&&!MESH_KINDS.has(t))return 0;
 }
 return y<=top+2?.5:1;
}
function meshSync(){
 if(!game)return false;
 const sv=game.meshMineV1;
 if(meshCore&&meshSeedBound===game.seed&&sv&&sv.id===meshId){
  if(sv.rev!==meshRev){sv.rev=meshRev;meshSaveDirty=true;} // a rolled-back draft: memory is newer
  return true;
 }
 meshCore=SSMeshCore.create({W:WW,H:WH,S:4,CH:8,seed:game.seed,host:{code:meshTileCode,amp:meshTileAmp}});
 meshPictures.clear();meshSeedBound=game.seed;meshStroke=null;meshSaveDirty=false;meshSaveSkipped=false;
 const ok=meshNormalizeSave(sv);
 if(ok){meshCore.decode(ok.o);meshId=ok.id;meshRev=ok.rev;game.meshMineV1=ok;}
 else{meshId=Date.now().toString(36)+Math.floor(Math.random()*1e9).toString(36);meshRev=0;game.meshMineV1={v:1,id:meshId,rev:0,o:''};}
 return true;
}
function meshOn(){return meshEnabled&&ssRegion==='mine'&&!!p&&meshSync();}
function meshPrepareSave(){
 if(!game||!meshCore||!meshSaveDirty)return;
 const sv=game.meshMineV1;
 if(!sv||sv.id!==meshId||meshSeedBound!==game.seed)return;
 const o=meshCore.encode();
 if(o.length>1.5e6){meshSaveSkipped=true;return;} // keep the last good field; tiles stay authoritative
 meshRev++;game.meshMineV1={v:1,id:meshId,rev:meshRev,o};meshSaveDirty=false;meshSaveSkipped=false;
}
function meshSolidPoint(x,y){
 const tx=Math.floor(x),ty=Math.floor(y),t=tile(tx,ty);
 if(t&&!meshCarvable(tx,ty,t))return solid(t);
 return meshCore.sample(x,y)>=128;
}
const MESH_BODY=(()=>{const pts=[],hw=PLAYER_HALF_WIDTH,rows=[.04,.26,.48,.7,PLAYER_HEIGHT],cols=[-hw,-hw/2,0,hw/2,hw];
 for(const r of rows)for(const c of cols){const corner=Math.abs(c)===hw&&(r===rows[0]||r===rows[4]);pts.push(corner?c*.78:c,-r);}
 return pts;})();
function meshCollides(x,y){
 const l=x-PLAYER_HALF_WIDTH,r=x+PLAYER_HALF_WIDTH,t=y-PLAYER_HEIGHT,b=y-.04;
 for(let tx=Math.floor(l);tx<=Math.floor(r);tx++)for(let ty=Math.floor(t);ty<=Math.floor(b);ty++){
  const tt=tile(tx,ty);if(tt&&solid(tt)&&!meshCarvable(tx,ty,tt))return true;
 }
 for(let i=0;i<MESH_BODY.length;i+=2)if(meshCore.sample(x+MESH_BODY[i],y+MESH_BODY[i+1])>=128)return true;
 return false;
}
function meshMoveStep(dx,dy){
 if(dx){const n=Math.ceil(Math.abs(dx)/.05),wasGrounded=p.grounded;
  for(let i=0;i<n;i++){const d=dx/n,s=Math.sign(d);
   if(!meshCollides(p.x+d,p.y)){p.x+=d;continue;}
   // Smooth ground: walk up slopes and low lips instead of stopping at every bump.
   let rise=0;
   if(p.vy>=-.5&&(p.grounded||meshCollides(p.x,p.y+.12))){
    for(let up=.03;up<=MESH_STEP_UP+1e-9;up+=.03){
     if(meshCollides(p.x+d,p.y-up)||meshCollides(p.x,p.y-up))continue;
     if(up>MESH_SLOPE_UP&&meshCollides(p.x+d+s*.2,p.y-up-.02))break; // a wall, not a lip
     rise=up;break;
    }
   }
   if(rise>0){p.x+=d;p.y-=rise;continue;}
   if(input.left||input.right)ssMineNotice(ssBlockedMoveNotice(p.x+d));p.vx=0;break;
  }
  if(wasGrounded&&p.vy>=0&&!meshCollides(p.x,p.y+.055)){
   for(let s=.03;s<=.3;s+=.03)if(meshCollides(p.x,p.y+s+.03)){p.y+=s;break;}
  }
 }
 if(dy){const n=Math.ceil(Math.abs(dy)/.07);
  for(let i=0;i<n;i++){const d=dy/n;
   if(!meshCollides(p.x,p.y+d)){p.y+=d;continue;}
   if(d<0){
    // Going up past the tip of a bulge: slip around it instead of hanging on a few pixels of rock.
    let slip=0;
    for(let k=.04;k<=MESH_HEAD_SLIP+1e-9&&!slip;k+=.04)for(const side of [-1,1]){
     if(!meshCollides(p.x+side*k,p.y)&&!meshCollides(p.x+side*k,p.y+d)){slip=side*k;break;}
    }
    if(slip){p.x+=slip;p.y+=d;continue;}
   }else p.grounded=true;
   p.vy=0;break;
  }
 }
}
// Old saves and tile-rule removals can leave the player a few pixels inside the smooth surface.
function meshUnstick(){
 if(!meshCollides(p.x,p.y))return;
 for(let r=.04;r<=1.6;r+=.04){
  for(const [dx,dy] of [[0,-1],[.5,-1],[-.5,-1],[1,0],[-1,0],[0,1]]){
   const len=Math.hypot(dx,dy),x=p.x+dx/len*r,y=p.y+dy/len*r;
   if(!meshCollides(x,y)){p.x=x;p.y=y;p.vy=Math.min(p.vy,0);meshStats.unstuck++;return;}
  }
 }
}
// Rope: a dug shaft has no square walls, so the straight line above the miner can graze a
// bulge that a tile shaft never had. When no anchor is found, look for one from a spot a short
// sidestep away (the way there must be open) and take that step as the rope goes taut.
function findRopeAnchor(ignoreActive=false){
 const found=meshBaseRopeAnchor(ignoreActive);
 if(found||!meshOn()||paused||!p||(rope.active&&!ignoreActive))return found;
 const x0=p.x;
 for(const dx of [-.1,.1,-.2,.2,-.3,.3,-.4,.4,-.5,.5]){
  let open=true;
  for(let s=.05;s<=Math.abs(dx)+1e-9;s+=.05)if(meshCollides(x0+Math.sign(dx)*s,p.y)){open=false;break;}
  if(!open)continue;
  let anchor=null;p.x=x0+dx;
  try{anchor=meshBaseRopeAnchor(ignoreActive);}finally{p.x=x0;}
  if(anchor)return {...anchor,meshX:x0+dx};
 }
 return null;
}
function meshRopeSettle(){
 const a=rope.active&&rope.anchor;
 if(!a||a.meshX===undefined)return;
 if(!meshCollides(a.meshX,p.y)){p.x=a.meshX;p.vx=0;}
 delete a.meshX;
}
function meshHand(){return {x:p.x,y:p.y-PLAYER_CENTER_FROM_FEET};}
function meshPointerWorld(){
 if(!meshPtr)return null;const r=cv.getBoundingClientRect();
 return {x:(meshPtr.cx-r.left+camera.x)/T,y:(meshPtr.cy-r.top+camera.y)/T};
}
// A held pointer keeps biting the spot in the world it was put on, as the tile target did:
// the camera following the miner must not drag the hole along with it.
function meshHoldWorld(){return meshPtr&&meshPtr.wx!==undefined?{x:meshPtr.wx,y:meshPtr.wy}:meshPointerWorld();}
function meshTrackPointer(e){
 const r=cv.getBoundingClientRect();
 meshPtr={cx:e.clientX,cy:e.clientY,touch:e.pointerType!=='mouse',wx:(e.clientX-r.left+camera.x)/T,wy:(e.clientY-r.top+camera.y)/T};
}
function meshRay(dx,dy,maxDist,ox=0,oy=0,side=false){
 const h=meshHand(),len=Math.hypot(dx,dy);if(!len)return null;dx/=len;dy/=len;
 for(let d=.12;d<=maxDist+1e-9;d+=.05){
  const x=h.x+ox+dx*d,y=h.y+oy+dy*d,tx=Math.floor(x),ty=Math.floor(y),t=tile(tx,ty);
  if(t&&!meshCarvable(tx,ty,t)){if(!solid(t))continue;return side?null:{x,y,dx,dy,dist:d,blocked:true,tx,ty,t};}
  if(meshCore.sample(x,y)>=128)return {x,y,dx,dy,dist:d,tx,ty,t};
 }
 return null;
}
// Pad and key digging must open a passage the miner fits through: probe across the body's
// width and bite at whichever rock is nearest, so the rim of the hole is cleared too.
function meshBodyRay(dx,dy,maxDist){
 const len=Math.hypot(dx,dy),ux=dx/len,uy=dy/len,half=dx&&dy?.42:dx?.46:PLAYER_HALF_WIDTH+.03; // a little wider than the body, so no ledge hides beside the rays
 const centre=meshRay(ux,uy,maxDist);
 if(centre&&centre.blocked)return centre;
 let best=centre;
 for(const off of [half/2,-half/2,half,-half]){
  const hit=meshRay(ux,uy,maxDist,-uy*off,ux*off,true);
  if(hit&&(!best||hit.dist<best.dist-.02))best=hit;
 }
 return best;
}
// Where the tool bites this frame: the pointer itself, or the first rock along the pad direction.
function meshAim(){
 const h=meshHand(),reach=effectiveMineReach(),tool=game.tool||'pickaxe';
 if(holdTarget&&meshPtr){
  const w=meshHoldWorld(),dist=Math.hypot(w.x-h.x,w.y-h.y),dx=dist?(w.x-h.x)/dist:p.facing||1,dy=dist?(w.y-h.y)/dist:0;
  if(dist>reach+MESH_REACH_SLACK)return {x:w.x,y:w.y,dx,dy,far:true,source:'pointer'};
  if(tool==='drill'){const hit=meshRay(dx,dy,Math.min(reach+MESH_REACH_SLACK,dist+.35));if(!hit)return null;return {...hit,valid:!hit.blocked,source:'pointer'};}
  const tx=Math.floor(w.x),ty=Math.floor(w.y),t=tile(tx,ty);
  if(t&&!meshCarvable(tx,ty,t))return solid(t)?{x:w.x,y:w.y,dx,dy,blocked:true,tx,ty,t,source:'pointer'}:null;
  return {x:w.x,y:w.y,dx,dy,tx,ty,t,valid:true,source:'pointer'};
 }
 let dirs=null;
 if(stickActive&&stickDir)dirs=[[stickDir.dx,stickDir.dy]];
 else if(input.act){const f=p.facing||1;dirs=[[f,0],[f,-1],[f,1],[0,1],[0,-1]];}
 if(!dirs)return null;
 for(const [dx,dy] of dirs){
  let hit=meshBodyRay(dx,dy,reach+.25);
  if(!hit&&stickActive){
   // wedged: nothing along the rays, yet the body cannot move that way - bite right at the body's edge
   const len=Math.hypot(dx,dy),ux=dx/len,uy=dy/len;
   if(meshCollides(p.x+ux*.1,p.y+uy*.1))hit={x:h.x+ux*.5,y:h.y+uy*.5,dx:ux,dy:uy,dist:.5,wedged:true};
  }
  if(!hit)continue;
  if(hit.blocked)return {...hit,source:'pad'};
  const push=tool==='drill'?0:MESH_PAD_BITE;
  return {...hit,x:hit.x+hit.dx*push,y:hit.y+hit.dy*push,valid:true,source:'pad'};
 }
 return null;
}
function meshAimTile(){
 const aim=meshAim();if(!aim||!aim.valid)return null;
 return {x:Math.floor(aim.x),y:Math.floor(aim.y)};
}
function meshHostRock(x,y){
 const base=terrainType(x,y);
 if(!base||!MESH_KINDS.has(base))return null;
 if(ORES.has(base)||base==='relic')return y-terrain(x)<6?'dirt':'stone';
 return base==='grass'?'dirt':base;
}
// Damage per second of work on one tile; 0 keeps it whole (fixed tiles, or ore that cannot be carried).
function meshFactor(tx,ty){
 const t=tile(tx,ty);
 if(!t){const k=meshHostRock(tx,ty)||'dirt';return miningRate(k)/tileHP(k);} // leftover rock: no reward
 if(!meshCarvable(tx,ty,t))return 0;
 const orig=t==='grass'||t==='sand'||t==='snow'?'dirt':t;
 if(SS_CARGO_WEIGHTS[orig]){
  const bonus=ORES.has(t)&&pickaxeOreBonusRate()>0&&rand(tx,ty,943)<pickaxeOreBonusRate()?1:0;
  if(!ssCargoCanCollect(orig,1+bonus)){
   if(performance.now()-ssCargoToastAt>1400){ssCargoToastAt=performance.now();ssMineNotice(ssCargoMissingMessage(orig,1+bonus),true);flash(ssCargoMissingMessage(orig,1+bonus));}
   return 0;
  }
 }
 return miningRate(t)*pickaxeTrace.multiplier(tx,ty,t)/tileHP(t);
}
function meshKeepUnderFeet(x,y){return Math.abs(x-p.x)<=PLAYER_HALF_WIDTH+.3&&y>=p.y-.2&&y<=p.y+.8;}
function meshSettleBreaks(tiles,ax,ay,tool){
 const broke=[];
 for(let i=0;i<tiles.length;i+=2){
  const tx=tiles[i],ty=tiles[i+1],t=tile(tx,ty);
  if(!meshCarvable(tx,ty,t))continue;
  if(meshCore.tileFrac(tx,ty)<MESH_BREAK_FRAC)broke.push({tx,ty,t,d:Math.hypot(tx+.5-ax,ty+.5-ay)});
 }
 if(!broke.length)return 0;
 broke.sort((a,b)=>a.d-b.d);let n=0;
 for(const b of broke){
  if(tile(b.tx,b.ty)!==b.t)continue; // a hammer wave may already have taken it
  meshBreakingKey=key(b.tx,b.ty);
  let ok=false;try{ok=breakBlock(b.tx,b.ty,b.t,tool==='hammer'&&n>0);}finally{meshBreakingKey=null;}
  if(ok){n++;meshStats.breaks++;}
 }
 if(n){const f=broke[0];meshStats.slivers+=meshCore.cleanupSlivers(f.tx-2,f.ty-2,f.tx+3,f.ty+3,10,meshKeepUnderFeet);}
 return n;
}
function meshApply(aim,amount){
 const tool=MESH_TOOL[game.tool]?game.tool:'pickaxe',spec=MESH_TOOL[tool];
 let ax=aim.x,ay=aim.y,bx=aim.x,by=aim.y;
 if(tool==='drill'){
  // the bit bores ahead along the drill line; tunnel bits and a spun-up motor reach further
  const bore=p16a3BoreRatio()>0&&p16DrillMotion.spin>=.6&&!p16DrillMotion.overheated?p16a3BoreRatio():0;
  const len=.8+.6*bore;bx=aim.x+aim.dx*len;by=aim.y+aim.dy*len;
 }else if(meshStroke&&Math.hypot(meshStroke.x-aim.x,meshStroke.y-aim.y)<1.6){ax=meshStroke.x;ay=meshStroke.y;}
 meshStroke={x:aim.x,y:aim.y};
 const inner=aim.source==='pad'?Math.max(spec.inner,.62):spec.inner;
 // the pad has to open a shaft as wide as the miner, so a pad-driven drill bites wider than an aimed one
 const R=aim.source==='pad'&&tool==='drill'?Math.max(spec.R,MESH_PAD_DRILL_R):spec.R;
 const gain=aim.source==='pad'&&tool==='drill'?spec.gain*MESH_PAD_DRILL_GAIN:spec.gain;
 const res=meshCore.carve({ax,ay,bx,by,R,inner,amount:amount*gain,factorOf:meshFactor});
 meshStats.lastAim={x:aim.x,y:aim.y,source:aim.source,tool,changed:res.changed};
 if(!res.changed)return false;
 meshStats.carves++;meshSaveDirty=true;rangeHintTime=MINING_RANGE_HINT_TTL;
 const tx=Math.floor(aim.x),ty=Math.floor(aim.y),t=tile(tx,ty)||meshHostRock(tx,ty)||'stone';
 const dmg=meshCore.damage(aim.x,aim.y)/255;
 meshCrack={stage:meshCore.sample(aim.x,aim.y)>=128?(dmg>.36?3:dmg>.2?2:dmg>.05?1:0):0,at:performance.now()};
 const broke=meshSettleBreaks(res.tiles,aim.x,aim.y,tool);
 if(!broke&&meshFxTimer>.11){meshFxTimer=0;
  mineSpark(aim.x-.5,aim.y-.5,t,false);burstMiningPixels(aim.x-.5,aim.y-.5,t,false);
  playSound(miningSfxType(t),tool==='drill'?1.13:tool==='hammer'?.86:1);
  miningHitFX={x:aim.x-.5,y:aim.y-.5,t,life:.12,maxLife:.12};
 }
 return true;
}
function meshAimNotice(aim,tap){
 if(aim.far&&tap){invalidReach={x:Math.floor(aim.x),y:Math.floor(aim.y),life:.65,maxLife:.65};rangeHintTime=.65;ssMineNotice(`사거리 밖 · 채굴 반경 ${effectiveMineReach().toFixed(2)}칸`,true);}
 else if(aim.blocked){
  if(tap){invalidReach={x:aim.tx,y:aim.ty,life:.55,maxLife:.55};rangeHintTime=.55;}
  ssMineNotice(aim.t==='bedrock'?'기반암은 채굴할 수 없어요':stationGeneratedTile(aim.tx,aim.ty)!==undefined?ssP0ProtectedFloorMsg(aim.tx):'설치한 구조물은 눌러서 다룰 수 있어요',tap);
 }
}
function meshMineHold(dt){
 meshFxTimer+=dt;
 if(game.tool!=='hammer')p16HammerFractures.clear();
 const drill=game.tool==='drill'&&!ssM16TransitionLocked;
 if(!drill)p16ResetDrillMotion(true);
 if((rope.active||ssM16TransitionLocked)&&(game.tool==='hammer'||game.tool==='drill')){if(drill)p16DrillIdle(dt);meshStroke=null;return;}
 const aim=meshAim();
 if(!aim||!aim.valid){if(drill)p16DrillIdle(dt);meshStroke=null;if(aim)meshAimNotice(aim,false);return;}
 balanceStats().miningSeconds+=dt;
 const boost=drill?p16DrillWork(dt,p16DrillDirection({x:Math.floor(aim.x),y:Math.floor(aim.y)})):1;
 meshApply(aim,dt*boost);
}
function meshTap(){
 const aim=meshAim();if(!aim)return;
 if(!aim.valid){meshAimNotice(aim,true);return;}
 meshFxTimer=1;meshApply(aim,MESH_TAP);
}
// A tile removed by tile rules (hammer wave, debug, older code paths) leaves a round hole, not a square.
function meshBeforeTile(x,y){if(meshOn())meshCore.beforeTileChange(x,y);}
function meshAfterTile(x,y,t,old){
 if(!meshOn())return;
 const filled=!!t&&MESH_KINDS.has(t);
 meshCore.afterTileChange(x,y,filled);meshSaveDirty=true;
 if(!t&&old&&MESH_KINDS.has(old)&&meshBreakingKey!==key(x,y)&&meshCore.tileFrac(x,y)>=.3){
  meshCore.carve({ax:x+.5,ay:y+.5,R:.78,inner:.5,force:true,factorOf:(tx,ty)=>(tx===x&&ty===y)||!tile(tx,ty)?1:0});
 }
}
function meshTexels(kind,v){
 const k=kind+v;let px=meshTexelCache.get(k);
 if(!px){const c=sprite(kind,v);px=new Uint32Array(c.getContext('2d').getImageData(0,0,16,16).data.buffer.slice(0));meshTexelCache.set(k,px);}
 return px;
}
function meshArt(kind){
 const name=duriOreVisualForTile(kind,0,0),img=name&&duriOreImages[name];
 if(!img||!img.complete||img.naturalWidth!==32)return null;
 let px=meshArtTexels.get(name);
 if(!px){const c=document.createElement('canvas');c.width=c.height=16;const g=c.getContext('2d');g.drawImage(img,0,0,16,16);
  px=new Uint32Array(g.getImageData(0,0,16,16).data.buffer.slice(0));meshArtTexels.set(name,px);}
 return px;
}
function meshShade(c,f,add){
 const r=Math.min(255,(c&255)*f+add),g=Math.min(255,((c>>>8)&255)*f+add*.75),b=Math.min(255,((c>>>16)&255)*f+add*.4);
 return (255<<24|(b<<16)|(g<<8)|r)>>>0;
}
function meshOver(c,a){
 const al=(a>>>24)/255;if(al<=0)return c;
 const mix=(s,d)=>Math.round(s*al+d*(1-al));
 return (255<<24|mix((a>>>16)&255,(c>>>16)&255)<<16|mix((a>>>8)&255,(c>>>8)&255)<<8|mix(a&255,c&255))>>>0;
}
function meshPaint(ci,cj,pic){
 const t0=performance.now(),core=meshCore,CH=core.CH,size=CH*MESH_TEX+2,n=CH+2,x0=ci*CH,y0=cj*CH;
 if(!meshBufD||meshBufD.length!==size*size){meshBufD=new Float32Array(size*size);meshBufDmg=new Float32Array(size*size);}
 core.raster(ci,cj,MESH_TEX,1,meshBufD,meshBufDmg);
 const kinds=new Array(n*n),amps=new Float32Array(n*n);
 for(let ty=0;ty<n;ty++)for(let tx=0;tx<n;tx++){
  const x=x0+tx-1,y=y0+ty-1,t=tile(x,y);
  kinds[ty*n+tx]=t?(meshCarvable(x,y,t)?t:null):(x>=0&&x<WW&&y>=0&&y<WH?meshHostRock(x,y):null);
  amps[ty*n+tx]=meshTileAmp(x,y);
 }
 const out=new Uint32Array(pic.img.data.buffer),W16=CH*MESH_TEX;
 for(let ty=0;ty<W16;ty++){
  const ly=ty>>4,gy=y0*16+ty;
  for(let tx=0;tx<W16;tx++){
   const o=(ty+1)*size+tx+1,q=ty*W16+tx;
   if(meshBufD[o]<128){out[q]=0;continue;}
   const lx=tx>>4,gx=x0*16+tx,home=(ly+1)*n+lx+1,amp=amps[home];
   let kind=kinds[home];
   const art=kind?meshArt(kind):null;
   if(amp>0&&!art){
    // strata bend: pick the rock from a gently displaced point so layers meet in curves
    const kx=Math.floor((gx+.5)/16+core.vnoise(gx*.045,gy*.045,301)*.32*amp),ky=Math.floor((gy+.5)/16+core.vnoise(gx*.045+31,gy*.045+57,302)*.32*amp);
    const far=kinds[(ky-y0+1)*n+kx-x0+1];
    if(far&&!duriOreVisualForTile(far,0,0))kind=far;
   }
   if(!kind){for(const d of [-n,1,n,-1,-n-1,-n+1,n+1,n-1]){if(kinds[home+d]&&!duriOreVisualForTile(kinds[home+d],0,0)){kind=kinds[home+d];break;}}}
   if(!kind)kind='stone';
   let c=meshTexels(kind,((x0+lx)*3+(y0+ly)*7)&3)[(ty&15)*16+(tx&15)];
   if(art&&kind===kinds[home])c=meshOver(c,art[(ty&15)*16+(tx&15)]);
   // pixel-art rim: lit from above, shaded on the other faces
   if(meshBufD[o-size]<128)c=meshShade(c,1.12,26);
   else if(meshBufD[o+size]<128||meshBufD[o-1]<128||meshBufD[o+1]<128)c=meshShade(c,.62,0);
   else if(meshBufD[o-size*2+0]<128&&ty>0)c=meshShade(c,1.06,8);
   const dmg=meshBufDmg[o];
   if(dmg>12){
    const stage=dmg>92?3:dmg>51?2:1,line=Math.abs(core.vnoise(gx*.21,gy*.21,377))+Math.abs(core.vnoise(gx*.11+9,gy*.11+4,378))*.5;
    if(line<.05+stage*.035)c=stage===3?meshShade(c,.5,70):meshShade(c,stage===2?.42:.58,0);
    else if(stage>=2)c=meshShade(c,.93,stage===3?10:0);
   }
   out[q]=c;
  }
 }
 pic.ctx.putImageData(pic.img,0,0);pic.dirty=false;
 meshStats.rasters++;meshStats.rasterMs+=performance.now()-t0;
}
function meshDrawWorld(){
 const core=meshCore,CH=core.CH,span=CH*T;
 // tile art arrives after the first frames: repaint once the atlases are in
 const art=(terrainOreAtlasReady?1:0)|(stationAtlasReady?2:0)|(Object.values(duriOreImages).every(i=>i.complete)?4:0);
 if(art!==meshArtState){meshArtState=art;meshTexelCache.clear();meshArtTexels.clear();for(const pic of meshPictures.values())pic.dirty=true;}
 for(const c of core.takeDirty()){const pic=meshPictures.get(c);if(pic)pic.dirty=true;}
 const c0=Math.max(0,Math.floor(camera.x/span)),c1=Math.min(core.CX-1,Math.floor((camera.x+viewW)/span));
 const r0=Math.max(0,Math.floor(camera.y/span)),r1=Math.min(core.CY-1,Math.floor((camera.y+viewH)/span));
 let budget=12;
 for(let cj=r0;cj<=r1;cj++)for(let ci=c0;ci<=c1;ci++){
  const id=cj*core.CX+ci;let pic=meshPictures.get(id);
  if(!pic){const canvas=document.createElement('canvas');canvas.width=canvas.height=CH*MESH_TEX;const g=canvas.getContext('2d');
   pic={canvas,ctx:g,img:g.createImageData(CH*MESH_TEX,CH*MESH_TEX),dirty:true,fresh:true,seen:0};meshPictures.set(id,pic);}
  if(pic.dirty&&(pic.fresh||budget>0)){meshPaint(ci,cj,pic);pic.fresh=false;budget--;}
  pic.seen=frame;
  ctx.drawImage(pic.canvas,Math.round(ci*span-camera.x),Math.round(cj*span-camera.y),span,span);
 }
 if(meshPictures.size>260)for(const [id,pic] of meshPictures)if(frame-pic.seen>600)meshPictures.delete(id);
}
function meshDrawWire(){
 if(!meshWire)return;
 const core=meshCore,span=core.CH*T;
 const c0=Math.max(0,Math.floor(camera.x/span)),c1=Math.min(core.CX-1,Math.floor((camera.x+viewW)/span));
 const r0=Math.max(0,Math.floor(camera.y/span)),r1=Math.min(core.CY-1,Math.floor((camera.y+viewH)/span));
 ctx.save();ctx.lineWidth=1;
 for(let cj=r0;cj<=r1;cj++)for(let ci=c0;ci<=c1;ci++){
  ctx.strokeStyle='#ffffff22';ctx.strokeRect(Math.round(ci*span-camera.x)+.5,Math.round(cj*span-camera.y)+.5,span,span);
  const s=core.contours(ci,cj);ctx.strokeStyle='#7dffd0';ctx.beginPath();
  for(let i=0;i<s.length;i+=4){ctx.moveTo(s[i]*T-camera.x,s[i+1]*T-camera.y);ctx.lineTo(s[i+2]*T-camera.x,s[i+3]*T-camera.y);}
  ctx.stroke();
 }
 ctx.restore();
}
function meshDrawAim(){
 meshDrawWire();
 let aim=meshAim();
 if(!aim&&meshPtr&&!meshPtr.touch){const w=meshPointerWorld(),h=meshHand();if(Math.hypot(w.x-h.x,w.y-h.y)<=effectiveMineReach()+MESH_REACH_SLACK&&meshSolidPoint(w.x,w.y))aim={x:w.x,y:w.y,valid:true,hover:true};}
 if(aim&&!aim.far){
  const spec=MESH_TOOL[game.tool]||MESH_TOOL.pickaxe,sx=aim.x*T-camera.x,sy=aim.y*T-camera.y;
  ctx.save();ctx.lineWidth=3;ctx.strokeStyle='#142732';ctx.beginPath();ctx.arc(sx,sy,spec.R*T*.72,0,Math.PI*2);ctx.stroke();
  ctx.lineWidth=1.5;ctx.strokeStyle=aim.blocked?'#ff9c8f':'#fff0a8';ctx.setLineDash(aim.hover?[4,4]:[]);ctx.stroke();ctx.setLineDash([]);
  ctx.fillStyle='#fff0a8';ctx.fillRect(Math.round(sx)-1,Math.round(sy)-1,3,3);
  if(performance.now()-meshCrack.at<2000&&!aim.hover){
   ctx.font='bold 11px system-ui';ctx.textAlign='center';ctx.lineWidth=3;ctx.strokeStyle='#183044';
   const label=`균열 ${meshCrack.stage}/3`,ly=sy-spec.R*T*.72-7;
   ctx.strokeText(label,sx,ly);ctx.fillStyle=meshCrack.stage>=3?'#ffb86b':'#fff4d8';ctx.fillText(label,sx,ly);
  }
  ctx.restore();
 }
 if(invalidReach&&invalidReach.life>0){
  const sx=Math.round(invalidReach.x*T-camera.x),sy=Math.round(invalidReach.y*T-camera.y);
  ctx.save();ctx.globalAlpha=Math.min(1,invalidReach.life/.25);drawCornerTarget(sx,sy,'#ff9c8f');ctx.restore();
 }
}
cv.addEventListener('pointerdown',e=>{meshTrackPointer(e);meshStroke=null;},true);
cv.addEventListener('pointermove',e=>{meshTrackPointer(e);},true);
for(const ev of ['pointerup','pointercancel','pointerleave'])cv.addEventListener(ev,e=>{meshStroke=null;if(e.pointerType!=='mouse'||ev==='pointerleave')meshPtr=null;},true);
// QA/debug handle (mirrors window.__sandstarDebug): read-only probes plus the wireframe toggle.
window.__sandstarMesh={
 state:()=>({enabled:meshEnabled,on:!!game&&!!p&&meshOn(),id:meshId,rev:meshRev,overrides:meshCore?meshCore.overrideCount():0,
  saveDirty:meshSaveDirty,saveSkipped:meshSaveSkipped,savedBytes:game?.meshMineV1?.o?.length||0,pictures:meshPictures.size,crack:meshCrack.stage,stats:{...meshStats}}),
 sample:(x,y)=>meshOn()?meshCore.sample(x,y):null,
 solid:(x,y)=>meshOn()?meshSolidPoint(x,y):null,
 frac:(x,y)=>meshOn()?meshCore.tileFrac(x,y):null,
 damage:(x,y)=>meshOn()?meshCore.damage(x,y):null,
 contours:(ci,cj)=>meshOn()?meshCore.contours(ci,cj):null,
 aim:()=>meshOn()?meshAim():null,
 toScreen:(x,y)=>({x:x*T-camera.x,y:y*T-camera.y}),
 wire:on=>{meshWire=!!on;return meshWire;},
 setEnabled:on=>{meshEnabled=!!on;return meshEnabled;},
};
