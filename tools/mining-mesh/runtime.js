/* SANDSTAR mining mesh 2026-12-18 (mining-mesh-20261218): continuous density terrain for the mine.
   Tile ids and game.edits stay as they are: a tile is still removed from game.edits when less
   than half of it is left, and the dug surface is kept in game.meshMineV1. Materials are paid one
   item a collected tile through a ledger that also records the removed volume
   (game.meshLedgerV1, see core.js createLedger). The build
   saves under its own lab key and only reads the official save as a copy (see patch.py). */
const MESH_KINDS=new Set(['dirt','grass','stone','sand','snow','orecoal','copper','iron','crystal','titanium','starshard','amber','opal','relic']);
const MESH_TEX=16,MESH_BREAK_FRAC=.5,MESH_STEP_UP=.5,MESH_HEAD_SLIP=.2,MESH_SLOPE_UP=.09;
// gain .5: a vertex opens when half its density is gone, so half the rate makes a tile aimed at
// its centre last as long as its tile HP did. Pad digging bites MESH_PAD_BITE ahead of the rock
// face so that a shaft still advances about one tile per tile-HP.
const MESH_TOOL={pickaxe:{R:.72,inner:.45,gain:.5},drill:{R:.5,inner:.6,gain:.45},hammer:{R:1,inner:.3,gain:.5}};
const MESH_PAD_BITE=.55,MESH_PAD_DRILL_R=.68,MESH_PAD_DRILL_GAIN=1.55,MESH_TAP=.18,MESH_REACH_SLACK=.1; // the pointer reaches as far as a tile centre did
// In the tile build a pad-driven drill loses the rock for a moment whenever tiles give way (the
// miner has to drop into reach of the next one): about .035 s per tile. The bit turns free for
// the same time here, so heat and spin build up as they did.
const MESH_PAD_DRILL_REST=.035;
// A pad held down and to the side cuts two columns with one tool; these keep the pace of the
// tile build (the wide hammer head takes both columns at once, so it is held back a little).
const MESH_PAD_SLANT_GAIN={pickaxe:1.12,drill:.8,hammer:.75};
let meshEnabled=!/[?&]mesh=0(&|$)/.test(location.search);
let meshCore=null,meshSeedBound=null,meshId='',meshRev=0,meshSaveDirty=false,meshSaveFail=null,meshSaveFailNoticeAt=-1e9;
// every vertex of the mine dug at once encodes to about 2.2M characters, so this is never met in play
const MESH_SAVE_MAX=3e6;
let meshPtr=null,meshStroke=null,meshFxTimer=0,meshBreakingKey=null,meshWire=false,meshArtState=-1,meshDrillRest=0;
let meshLedger=null;
let meshCrack={stage:0,at:-1e9},meshStats={carves:0,breaks:0,rasters:0,rasterMs:0,slivers:0,unstuck:0,lastAim:null};
const meshPictures=new Map(),meshTexelCache=new Map(),meshArtTexels=new Map();
let meshBufD=null,meshBufDmg=null;

function meshNormalizeSave(raw){
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||raw.v!==1||typeof raw.id!=='string'||raw.id.length>40||typeof raw.o!=='string'||raw.o.length>MESH_SAVE_MAX)return undefined;
 return {v:1,id:raw.id,rev:Number.isSafeInteger(raw.rev)&&raw.rev>=0?raw.rev:0,o:raw.o};
}
function meshNormalizeLedger(raw){
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||raw.v!==2||typeof raw.id!=='string'||raw.id.length>40)return undefined; // v1 paid by volume alone: not carried over
 const probe=SSMeshCore.createLedger();
 if(!probe.decode(raw))return undefined;
 return {v:2,id:raw.id,...probe.encode()};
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
  if(!game.meshLedgerV1||game.meshLedgerV1.id!==meshId)meshSaveDirty=true;
  return true;
 }
 meshCore=SSMeshCore.create({W:WW,H:WH,S:4,CH:8,seed:game.seed,host:{code:meshTileCode,amp:meshTileAmp}});
 meshPictures.clear();meshSeedBound=game.seed;meshStroke=null;meshSaveDirty=false;meshDrillRest=0;
 const ok=meshNormalizeSave(sv);
 if(ok){meshCore.decode(ok.o);meshId=ok.id;meshRev=ok.rev;game.meshMineV1=ok;}
 else{meshId=Date.now().toString(36)+Math.floor(Math.random()*1e9).toString(36);meshRev=0;game.meshMineV1={v:1,id:meshId,rev:0,o:''};}
 // the ledger belongs to one surface: with another surface (or none stored) it starts empty,
 // and tiles dug before simply pay as whole tiles when they give way
 meshLedger=SSMeshCore.createLedger();
 const lg=meshNormalizeLedger(game.meshLedgerV1);
 if(lg&&lg.id===meshId)meshLedger.decode(lg);
 game.meshLedgerV1={v:2,id:meshId,...meshLedger.encode()};
 return true;
}
function meshOn(){return meshEnabled&&ssRegion==='mine'&&!!p&&meshSync();}
function meshPrepareSave(){
 if(!game||!meshCore||!meshSaveDirty)return;
 const sv=game.meshMineV1;
 if(!sv||sv.id!==meshId||meshSeedBound!==game.seed)return;
 const o=meshCore.encode();
 // Tiles and their surface are written together or not at all: a save that cannot hold the
 // surface fails as a whole, and the previous save stays as it was.
 if(o.length>MESH_SAVE_MAX)throw Error('mesh surface too large to save');
 meshRev++;game.meshMineV1={v:1,id:meshId,rev:meshRev,o};
 game.meshLedgerV1={v:2,id:meshId,...meshLedger.encode()};meshSaveDirty=false;
}
// Reward ledger: rock removed from standing tiles is put on record by volume, the rest of a tile when
// it gives way (breakBlock). Items are paid for the tiles that gave way, one a tile.
function meshLedgerKind(t){return t==='grass'||t==='sand'||t==='snow'?'dirt':t;}
function meshLedgerSettle(x,y,quiet){
 const got={};
 const n=meshLedger.settle(k=>ssCargoCanCollect(k,1),k=>{
  game.inv[k]=(game.inv[k]||0)+1;if(SS_CARGO_WEIGHTS[k])ssCargoCollect(k,1);got[k]=(got[k]||0)+1;
 },{x,y});
 if(!n)return 0;
 meshSaveDirty=true;
 if(!quiet)for(const k of Object.keys(got))popText(x,y,`+${got[k]} ${MATERIAL_NAMES[k]||k}`,ORES.has(k)?'#f3de94':'#d7f7dd');
 return n;
}
function meshLedgerAbsorb(x,y){
 const vol=meshCore.takeVolume();if(!vol.length)return;
 let credited=0;
 for(let i=0;i<vol.length;i+=2){
  const cell=vol[i],tx=cell%WW,ty=(cell-tx)/WW,t=tile(tx,ty);
  if(!meshCarvable(tx,ty,t)||t==='relic')continue; // rubble of a tile that was paid in full, or no material
  credited+=meshLedger.credit(meshLedgerKind(t),cell,vol[i+1]);
 }
 if(credited){meshSaveDirty=true;meshLedgerSettle(x,y,false);}
}
// breakBlock pays through these two while the mesh is on (see patch.py)
function meshLedgerDirect(orig){game.inv[orig]=(game.inv[orig]||0)+1;if(SS_CARGO_WEIGHTS[orig])ssCargoCollect(orig,1);}
function meshLedgerTile(x,y,orig){
 // a material name the ledger does not take is paid as the tile build pays it
 try{meshLedger.close(orig,y*WW+x);}catch(e){meshLedgerDirect(orig);popText(x,y,'+1 '+(MATERIAL_NAMES[orig]||orig),'#d7f7dd');return;}
 meshSaveDirty=true;meshLedgerSettle(x,y,false);
}
function meshLedgerBonus(x,y,orig){
 try{meshLedger.bonus(orig,1);}catch(e){meshLedgerDirect(orig);return;}
 meshSaveDirty=true;meshLedgerSettle(x,y,true);
}
// Called by saveGame with the outcome of the write. A failed write leaves the stored save
// untouched (terrain and rewards of the last good save); the player is told, also on silent
// autosaves, and the next save tries again with the full state.
function meshSaveResult(ok,e){
 if(ok){if(meshSaveFail){meshSaveFail=null;flash('저장이 복구됐어요');}return;}
 const first=!meshSaveFail;
 meshSaveFail={count:(meshSaveFail?meshSaveFail.count:0)+1,reason:String(e&&e.message||e).slice(0,120)};
 if(first||performance.now()-meshSaveFailNoticeAt>20000){meshSaveFailNoticeAt=performance.now();flash('저장 실패: 직전 저장을 그대로 두었어요. 메뉴에서 파일로 내보내세요.');}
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
// Rope on the mesh. Three separate questions, each asked of the same surface that is drawn
// and collided with: can the body travel the path, does the cable cross rock, and is there
// still rock where the rope touches.
const MESH_ROPE_CONTACT_R=.3;
// Body path of a vertical pull, with the stepping rule the climb itself uses (straight up,
// slipping sideways past the tip of a bulge), so the planned climb and the real one agree.
function meshRopePath(x,y0,y1){
 let y=y0;
 if(meshCollides(x,y))return {ok:false,x,y};
 while(y>y1+1e-9){
  const d=-Math.min(.05,y-y1);
  if(!meshCollides(x,y+d)){y+=d;continue;}
  let slip=0;
  for(let k=.04;k<=MESH_HEAD_SLIP+1e-9&&!slip;k+=.04)for(const side of [-1,1]){
   if(!meshCollides(x+side*k,y)&&!meshCollides(x+side*k,y+d)){slip=side*k;break;}
  }
  if(!slip)return {ok:false,x,y};
  x+=slip;y+=d;
 }
 return {ok:true,x,y};
}
// Cable: no rock between the miner's centre and the contact (the last 5% belongs to the contact).
function meshRopeSight(faceX,faceY){
 const sx=p.x,sy=p.y-PLAYER_CENTER_FROM_FEET;
 for(let i=1;i<20;i++){const f=i/20;if(meshSolidPoint(sx+(faceX-sx)*f,sy+(faceY-sy)*f))return false;}
 return true;
}
// Contact: the tile rule names a face point on the tile's edge; the rope really touches the
// first rock from there towards the middle of the anchor tile.
// Only rock of the anchor tile itself counts: rubble left in a cell whose tile has been
// collected neither takes a rope nor keeps one.
function meshRopeContact(x,y,faceX,faceY,up){
 let dx=up?0:x+.5-faceX,dy=up?-1:y+.5-faceY;const len=Math.hypot(dx,dy)||1;dx/=len;dy/=len;
 for(let d=0;d<=1.05;d+=.04){
  const cx=faceX+dx*d,cy=faceY+dy*d;
  if(Math.floor(cx)!==x||Math.floor(cy)!==y)continue;
  if(meshSolidPoint(cx,cy))return {faceX:cx-dx*.02,faceY:cy-dy*.02};
 }
 return null;
}
function meshRopeSupport(a){
 let hits=0,n=0;
 for(let iy=-6;iy<=6;iy++)for(let ix=-6;ix<=6;ix++){
  if(ix*ix+iy*iy>36)continue;n++;
  const sx=a.faceX+ix*MESH_ROPE_CONTACT_R/6,sy=a.faceY+iy*MESH_ROPE_CONTACT_R/6;
  if(Math.floor(sx)===a.x&&Math.floor(sy)===a.y&&meshSolidPoint(sx,sy))hits++;
 }
 return {hits,n};
}
// The rope holds while its anchor tile stands and that tile has rock at the contact. It lets go
// the tick either is gone: the tile is collected (as in the tile build), or the contact is dug out.
function meshRopeHolds(a){
 if(!a)return false;
 if(!solid(tile(a.x,a.y)))return false;
 if(!a.contact){ // anchors made by tile rules (aimed shots, surface exits): put them on the real surface once
  const c=meshRopeContact(a.x,a.y,a.faceX,a.faceY,false);
  if(!c)return false;
  a.faceX=c.faceX;a.faceY=c.faceY;a.contact=true;
 }
 return meshRopeSupport(a).hits>0;
}
function meshFindRopeAnchor(ignoreActive){
 if(paused||!p||(rope.active&&!ignoreActive))return null;
 const nearestExit=ropeSurfaceExitPlan();
 if(nearestExit&&p.y>nearestExit.exitY+.15)return {...nearestExit.anchor,targetY:nearestExit.exitY,surfaceExitPlan:nearestExit};
 const foot=p.y;
 for(let rise=9;rise>=3;rise--){
  const y=Math.floor(foot-rise),targetY=y+2.05;if(targetY>foot-1.05||y<0)continue;
  const path=meshRopePath(p.x,foot,targetY);if(!path.ok)continue;
  const c=Math.floor(path.x);
  for(let off=0;off<=2;off++)for(const side of off===0?[0]:[-1,1]){
   const x=c+off*side,t=tile(x,y);if(!solid(t)||t==='bedrock')continue;
   const contact=meshRopeContact(x,y,off===0?path.x:x+(side<0?1.02:-.02),y+1.01,off===0);
   if(!contact||Math.hypot(contact.faceX-p.x,contact.faceY-(foot-PLAYER_CENTER_FROM_FEET))>11.4)continue;
   if(!meshRopeSight(contact.faceX,contact.faceY))continue;
   return {x,y,faceX:contact.faceX,faceY:contact.faceY,targetY,contact:true};
  }
 }
 const exit=ropeSurfaceExitPlan();
 return exit?{...exit.anchor,targetY:exit.exitY,surfaceExitPlan:exit}:null;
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
// near: only rock in a tile cell the tile rule can reach (centre to centre) counts, as for the pad
// of the tile build; the first rock further out ends the ray.
function meshRay(dx,dy,maxDist,ox=0,oy=0,side=false,near=false){
 const h=meshHand(),len=Math.hypot(dx,dy);if(!len)return null;dx/=len;dy/=len;
 for(let d=.12;d<=maxDist+1e-9;d+=.05){
  const x=h.x+ox+dx*d,y=h.y+oy+dy*d,tx=Math.floor(x),ty=Math.floor(y),t=tile(tx,ty);
  if(t&&!meshCarvable(tx,ty,t)){if(!solid(t))continue;return side||(near&&!canReach(tx,ty))?null:{x,y,dx,dy,dist:d,blocked:true,tx,ty,t};}
  if(meshCore.sample(x,y)>=128)return near&&!canReach(tx,ty)?null:{x,y,dx,dy,dist:d,tx,ty,t};
 }
 return null;
}
// Pad and key digging must open a passage the miner fits through: probe across the body's
// width and bite at whichever rock is nearest, so the rim of the hole is cleared too.
function meshBodyRay(dx,dy,maxDist){
 const len=Math.hypot(dx,dy),ux=dx/len,uy=dy/len,half=dx&&dy?.42:dx?.46:PLAYER_HALF_WIDTH+.03; // a little wider than the body, so no ledge hides beside the rays
 const centre=meshRay(ux,uy,maxDist,0,0,false,true);
 if(centre&&centre.blocked)return centre;
 let best=centre;
 for(const off of [half/2,-half/2,half,-half]){
  const hit=meshRay(ux,uy,maxDist,-uy*off,ux*off,true,true);
  if(hit&&(!best||hit.dist<best.dist-.02))best=hit;
 }
 return best;
}
// Where the tool bites this frame: the pointer itself, or the first rock along the pad direction.
// Rubble of a collected tile under the feet holds the body across two rows, and a level pad cut
// would then take two tiles where the tile build, standing on its flat floor, takes one. So the
// rubble goes first, down to the floor of that tile.
let meshRubbleSkipUntil=0;
// rows the body stands in; a tenth of a tile of slack, as resting feet sit a little off the grid line
function meshBodyRows(){return [Math.floor(p.y-PLAYER_HEIGHT+.1),Math.floor(p.y-.1)];}
function meshRubbleUnderFeet(){
 const rows=meshBodyRows(),fy=rows[1],lift=fy+1-p.y;
 if(rows[0]===fy||performance.now()<meshRubbleSkipUntil)return null;
 let best=null;
 for(const off of [0,.17,-.17,.34,-.34]){
  const hit=meshRay(0,1,PLAYER_CENTER_FROM_FEET+lift-.04,off,0,true,true);
  if(hit&&hit.ty===fy&&!tile(hit.tx,hit.ty)&&(!best||hit.dist<best.dist-.02))best=hit;
 }
 return best&&{...best,rubble:true};
}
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
  let hit=stickActive&&dx&&!dy?meshRubbleUnderFeet():null;
  if(!hit)hit=meshBodyRay(dx,dy,reach+.25);
  if(dx&&dy>0){
   // Down and to the side: the tile build takes the tile under the feet and the one beside it in
   // turn, so the miner sinks in a shaft two tiles wide. Here the slanted cut comes first, and
   // once it has nothing left in reach the floor under the body goes, which lets the miner down
   // to the next level of the side column.
   if(!hit||hit.blocked){const floor=meshBodyRay(0,1,reach+.25);if(floor&&!floor.blocked)hit=floor;}
   if(hit)hit={...hit,slant:true};
  }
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
// Damage per second of work on one tile. 0: a fixed tile. Below 0: ore that cannot be carried,
// which is kept whole, edges included, so nothing of it is seen to wear away while it pays nothing.
function meshFactor(tx,ty){
 const t=tile(tx,ty);
 if(!t){const k=meshHostRock(tx,ty)||'dirt';return miningRate(k)/tileHP(k);} // rubble of a paid tile: no reward
 if(!meshCarvable(tx,ty,t))return 0;
 const orig=t==='grass'||t==='sand'||t==='snow'?'dirt':t;
 if(SS_CARGO_WEIGHTS[orig]){
  const bonus=ORES.has(t)&&pickaxeOreBonusRate()>0&&rand(tx,ty,943)<pickaxeOreBonusRate()?1:0;
  if(!ssCargoCanCollect(orig,1+bonus)){
   meshBlockedTile={x:tx,y:ty,orig,need:1+bonus};
   return -1;
  }
 }
 return miningRate(t)*pickaxeTrace.multiplier(tx,ty,t)/tileHP(t);
}
let meshBlockedTile=null;
// Pad digging reaches as far as the tile rule does: tiles beyond it are not cut (ore that cannot
// be carried stays whole there too). A level cut takes only the rows the body stands in, as the
// tile build takes the one tile beside the miner.
let meshPadRows=null,meshPadRubble=false;
function meshPadFactor(tx,ty){
 if(canReach(tx,ty)&&(!meshPadRows||(ty>=meshPadRows[0]&&ty<=meshPadRows[1]))&&!(meshPadRubble&&tile(tx,ty)))return meshFactor(tx,ty);
 const b=meshBlockedTile,f=meshFactor(tx,ty);meshBlockedTile=b;
 return f<0?-1:0;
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
 if(n){const f=broke[0];meshStats.slivers+=meshCore.cleanupSlivers(f.tx-2,f.ty-2,f.tx+3,f.ty+3,10,meshKeepUnderFeet);meshLedgerAbsorb(f.tx,f.ty);}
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
 const gain=(aim.source==='pad'&&tool==='drill'?spec.gain*MESH_PAD_DRILL_GAIN:spec.gain)*(aim.slant?MESH_PAD_SLANT_GAIN[tool]:1);
 meshBlockedTile=null;
 meshPadRubble=aim.source==='pad'&&!!aim.rubble;
 meshPadRows=meshPadRubble?[aim.ty,aim.ty]:aim.source==='pad'&&!aim.slant&&aim.dy===0?meshBodyRows():null;
 const res=meshCore.carve({ax,ay,bx,by,R,inner,amount:amount*gain,factorOf:aim.source==='pad'?meshPadFactor:meshFactor});
 if(meshPadRubble&&!res.changed)meshRubbleSkipUntil=performance.now()+400; // nothing there gives way: go on with the level cut
 meshStats.lastAim={x:aim.x,y:aim.y,source:aim.source,tool,changed:res.changed};
 const tx=Math.floor(aim.x),ty=Math.floor(aim.y);
 // full cargo: say so when the tool is on the ore itself, or when nothing else gave way
 if(meshBlockedTile&&(!res.changed||(meshBlockedTile.x===tx&&meshBlockedTile.y===ty))&&performance.now()-ssCargoToastAt>1400){
  const b=meshBlockedTile;ssCargoToastAt=performance.now();ssMineNotice(ssCargoMissingMessage(b.orig,b.need),true);flash(ssCargoMissingMessage(b.orig,b.need));
 }
 if(!res.changed)return false;
 meshStats.carves++;meshSaveDirty=true;rangeHintTime=MINING_RANGE_HINT_TTL;
 meshLedgerAbsorb(tx,ty);
 const t=tile(tx,ty)||meshHostRock(tx,ty)||'stone';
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
 if(!aim||!aim.valid){if(drill)p16DrillIdle(dt);meshStroke=null;meshDrillRest=0;if(aim)meshAimNotice(aim,false);return;}
 const padDrill=drill&&aim.source==='pad';
 let work=dt;
 if(padDrill&&meshDrillRest>0){ // the bit turns free for a moment after tiles gave way
  const rest=Math.min(dt,meshDrillRest);meshDrillRest-=rest;work=dt-rest;p16DrillIdle(rest);
  if(work<1e-6)return;
 }else if(!padDrill)meshDrillRest=0;
 balanceStats().miningSeconds+=work;
 const boost=drill?p16DrillWork(work,p16DrillDirection({x:Math.floor(aim.x),y:Math.floor(aim.y)})):1;
 const before=meshStats.breaks;
 meshApply(aim,work*boost);
 if(padDrill)meshDrillRest+=MESH_PAD_DRILL_REST*(meshStats.breaks-before);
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
 if(t!==old)meshLedger.release(y*WW+x); // breakBlock, if this is one, closes the account right after
 meshCore.afterTileChange(x,y,filled);meshSaveDirty=true;
 for(let cj=Math.floor((y-2)/meshCore.CH);cj<=Math.floor((y+2)/meshCore.CH);cj++)for(let ci=Math.floor((x-2)/meshCore.CH);ci<=Math.floor((x+2)/meshCore.CH);ci++){
  const pic=meshPictures.get(cj*meshCore.CX+ci);if(pic)pic.rockStale=true;
 }
 if(!t&&old&&MESH_KINDS.has(old)&&meshBreakingKey!==key(x,y)&&meshCore.tileFrac(x,y)>=.3){
  meshCore.carve({ax:x+.5,ay:y+.5,R:.78,inner:.5,force:true,factorOf:(tx,ty)=>(tx===x&&ty===y)||!tile(tx,ty)?1:0});
 }
 meshLedgerAbsorb(x,y);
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
// Rock is painted from world texel coordinates (16 texels a tile), never from a repeated tile
// picture: strata, seams, joints and speckles run on across tiles and chunks. Only the colours
// are read from the tile art, so the mesh keeps the game's palette.
const meshPalettes=new Map();
function meshLum(c){return (c&255)*.3+((c>>>8)&255)*.59+((c>>>16)&255)*.11;}
function meshPalette(kind){
 let pal=meshPalettes.get(kind);if(pal)return pal;
 const px=meshTexels(kind,0),count=new Map();
 for(let i=kind==='grass'||kind==='snow'?96:0;i<256;i++)count.set(px[i],(count.get(px[i])||0)+1);
 const ranked=[...count.entries()].sort((a,b)=>b[1]-a[1]),base=ranked[0][0],lb=meshLum(base);
 const darker=ranked.filter(e=>e[1]>=4&&meshLum(e[0])<lb-5).map(e=>e[0]).sort((a,b)=>meshLum(b)-meshLum(a));
 const lighter=ranked.filter(e=>e[1]>=4&&meshLum(e[0])>lb+5).map(e=>e[0]);
 pal={base,seam:darker.length?darker[0]:meshShade(base,.84,0),mark:darker.length?darker[darker.length-1]:meshShade(base,.7,0),light:lighter.length?lighter[0]:meshShade(base,1.06,5)};
 if(kind==='grass'){const top=px[1*16+8],low=px[3*16+8];pal.capLight=top;pal.capDark=meshLum(low)<meshLum(top)?low:meshShade(top,.78,0);}
 meshPalettes.set(kind,pal);return pal;
}
// colours an ore tile adds on top of its host rock, darkest first
function meshOrePalette(kind){
 const k='ore:'+kind;let pal=meshPalettes.get(k);if(pal)return pal;
 const host=new Set();for(const h of ['stone','dirt'])for(let v=0;v<4;v++)for(const c of meshTexels(h,v))host.add(c);
 const own=new Map();for(let v=0;v<4;v++)for(const c of meshTexels(kind,v))if(!host.has(c))own.set(c,(own.get(c)||0)+1);
 const list=[...own.entries()].filter(e=>e[1]>=3).map(e=>e[0]).sort((a,b)=>meshLum(a)-meshLum(b));
 pal=list.length?{dark:list[0],mid:list[list.length>>1],light:list[list.length-1]}:null;
 meshPalettes.set(k,pal);return pal;
}
function meshRockTexel(kind,gx,gy){
 const core=meshCore,pal=meshPalette(kind==='grass'?'dirt':kind),stone=kind==='stone';
 // bedding: layers a few texels thick that rise and dip gently across the whole mine
 const s=gy+core.vnoise(gx*.021,gy*.034,311)*6+core.vnoise(gx*.083,gy*.061,312)*2.2,th=stone?9:7;
 const layer=Math.floor(s/th),row=s-layer*th;
 let c=core.vnoise(layer,3,313)>.4?pal.light:pal.base;
 if(row<1&&core.vnoise(gx*.11,layer*5.7,314)>-.15)c=pal.seam;
 else if(stone){
  const cell=Math.floor((gx+layer*5)/11);
  if(core.vnoise(cell*1.7,layer*2.3,316)>.15&&gx===cell*11-layer*5+Math.floor((core.vnoise(cell,layer,315)*.5+.5)*11))c=pal.seam;
 }
 const h=core.vnoise(gx,gy,317);
 if(h>.93)c=pal.mark;else if(h<-.955)c=pal.light;
 else if(!stone&&core.vnoise(gx>>1,gy,318)>.9)c=pal.mark;
 return c;
}
// Ore sits in the rock as blobs laid out in world texels, so neighbouring ore tiles read as one vein.
function meshOreBlob(gx,gy){return meshCore.vnoise(gx*.19,gy*.19,331)+meshCore.vnoise(gx*.41+5,gy*.41+9,332)*.35>.26;}
function meshOreNugget(gx,gy,tx,ty){ // every ore tile shows at least one nugget
 const cx=tx*16+4+Math.floor((meshCore.vnoise(tx,ty,333)*.5+.5)*8),cy=ty*16+4+Math.floor((meshCore.vnoise(tx,ty,334)*.5+.5)*8);
 const ax=Math.abs(gx-cx),ay=Math.abs(gy-cy);return (ax<=2&&ay<=1)||(ax<=1&&ay<=2);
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
 // The rock colour of a texel only changes when tiles change, so it is kept with the picture;
 // a repaint while digging only redoes the outline, the rim and the cracks.
 if(!pic.rock||pic.rockStale){if(!pic.rock)pic.rock=new Uint32Array(W16*W16);else pic.rock.fill(0);pic.rockStale=false;}
 const rock=pic.rock;
 for(let ty=0;ty<W16;ty++){
  const ly=ty>>4,gy=y0*16+ty;
  for(let tx=0;tx<W16;tx++){
   const o=(ty+1)*size+tx+1,q=ty*W16+tx;
   if(meshBufD[o]<128){out[q]=0;continue;}
   const lx=tx>>4,gx=x0*16+tx,home=(ly+1)*n+lx+1,amp=amps[home];
   let c=rock[q];
   if(!c){
   let kind=kinds[home],kx=x0+lx,ky=y0+ly;
   if(amp>0){
    // strata bend: pick the rock from a gently displaced point so layers meet in curves
    const fx=Math.floor((gx+.5)/16+core.vnoise(gx*.045,gy*.045,301)*.32*amp),fy=Math.floor((gy+.5)/16+core.vnoise(gx*.045+31,gy*.045+57,302)*.32*amp);
    const far=kinds[(fy-y0+1)*n+fx-x0+1];
    if(far&&!(kind&&duriOreVisualForTile(kind,0,0))&&!duriOreVisualForTile(far,0,0)){kind=far;kx=fx;ky=fy;}
   }
   if(!kind){for(const d of [-n,1,n,-1,-n-1,-n+1,n+1,n-1]){if(kinds[home+d]&&!duriOreVisualForTile(kinds[home+d],0,0)){kind=kinds[home+d];break;}}}
   if(!kind)kind='stone';
   const ore=ORES.has(kind)||kind==='relic',host=ore?(meshHostRock(kx,ky)||'stone'):kind;
   c=meshRockTexel(host,gx,gy);
   if(ore){
    const art=meshArt(kind);
    if(art){
     // detailed ore art: a pocket with a ragged edge inside the rock, not a square block
     const a=art[(ty&15)*16+(tx&15)];
     if(kind==='relic'||Math.hypot((tx&15)-7.5,(ty&15)-7.5)+core.vnoise(gx*.31,gy*.31,341)*2.2<7.1)c=meshOver(c,a);
    }else{
     const pal=meshOrePalette(kind),inTile=(u,v)=>meshOreBlob(u,v)||meshOreNugget(u,v,kx,ky);
     if(pal&&inTile(gx,gy))c=!inTile(gx,gy-1)||!inTile(gx-1,gy)?pal.light:!inTile(gx+1,gy)||!inTile(gx,gy+1)?pal.dark:pal.mid;
    }
   }
   rock[q]=c;
   }
   if(kinds[home]==='grass'){
    // turf follows the real surface: a green cap wherever grass rock meets the air above
    let depth=9;for(let k=1;k<=4&&depth>8;k++)if(core.sample((gx+.5)/16,(gy-k+.5)/16)<128)depth=k-1;
    const pal=meshPalette('grass');
    if(depth<2)c=pal.capLight;else if(depth===2||(depth===3&&core.vnoise(gx,7,343)>0))c=pal.capDark;
   }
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
 if(art!==meshArtState){meshArtState=art;meshTexelCache.clear();meshArtTexels.clear();meshPalettes.clear();for(const pic of meshPictures.values()){pic.dirty=true;pic.rockStale=true;}}
 for(const c of core.takeDirty()){const pic=meshPictures.get(c);if(pic)pic.dirty=true;}
 const c0=Math.max(0,Math.floor(camera.x/span)),c1=Math.min(core.CX-1,Math.floor((camera.x+viewW)/span));
 const r0=Math.max(0,Math.floor(camera.y/span)),r1=Math.min(core.CY-1,Math.floor((camera.y+viewH)/span));
 // Painting is spread over frames: pictures being dug are redone at once, new ones as far as
 // the frame's time allows (a far jump shows flat rock for a frame or two), and one picture
 // just outside the view is prepared per frame so walking never waits for paint.
 const t0=performance.now();let budget=12,fresh=0;
 const picture=id=>{let pic=meshPictures.get(id);
  if(!pic){const canvas=document.createElement('canvas');canvas.width=canvas.height=CH*MESH_TEX;const g=canvas.getContext('2d');
   pic={canvas,ctx:g,img:g.createImageData(CH*MESH_TEX,CH*MESH_TEX),dirty:true,fresh:true,seen:0,rock:null,rockStale:false};meshPictures.set(id,pic);}
  return pic;};
 for(let cj=r0;cj<=r1;cj++)for(let ci=c0;ci<=c1;ci++){
  const pic=picture(cj*core.CX+ci);
  if(pic.dirty){
   if(pic.fresh){if(fresh<2||performance.now()-t0<9){meshPaint(ci,cj,pic);pic.fresh=false;fresh++;}}
   else if(budget>0){meshPaint(ci,cj,pic);budget--;}
  }
  pic.seen=frame;
  if(pic.fresh)meshPlaceholder(ci,cj);
  else ctx.drawImage(pic.canvas,Math.round(ci*span-camera.x),Math.round(cj*span-camera.y),span,span);
 }
 if(!fresh&&performance.now()-t0<4){
  ring:for(let cj=Math.max(0,r0-1);cj<=Math.min(core.CY-1,r1+1);cj++)for(let ci=Math.max(0,c0-1);ci<=Math.min(core.CX-1,c1+1);ci++){
   if(cj>=r0&&cj<=r1&&ci>=c0&&ci<=c1)continue;
   const pic=picture(cj*core.CX+ci);pic.seen=frame;
   if(pic.fresh){meshPaint(ci,cj,pic);pic.fresh=false;break ring;}
  }
 }
 if(meshPictures.size>260)for(const [id,pic] of meshPictures)if(frame-pic.seen>600)meshPictures.delete(id);
}
function meshPlaceholder(ci,cj){
 const CH=meshCore.CH;
 for(let ty=0;ty<CH;ty++)for(let tx=0;tx<CH;tx++){
  const x=ci*CH+tx,y=cj*CH+ty,t=tile(x,y);if(!t||!meshCarvable(x,y,t))continue;
  const c=meshPalette(ORES.has(t)||t==='relic'?(meshHostRock(x,y)||'stone'):t==='grass'?'dirt':t).base;
  ctx.fillStyle=`rgb(${c&255},${(c>>>8)&255},${(c>>>16)&255})`;ctx.fillRect(Math.round(x*T-camera.x),Math.round(y*T-camera.y),T,T);
 }
}
// Fog of the mine without the tile grid. The explored set and the sight rule are untouched:
// every cell the tile rule hides stays fully covered (the soft edge only eats into the visible
// disc), and remembered rock is drawn as a soft silhouette instead of framed squares.
let meshFogCanvas=null,meshFogCells=null;
function meshDrawFog(fade){
 const fx0=Math.floor(camera.x/T)-1,fy0=Math.floor(camera.y/T)-1,cols=Math.ceil(viewW/T)+3,rows=Math.ceil(viewH/T)+3;
 if(!meshFogCanvas){meshFogCanvas=document.createElement('canvas');meshFogCells=document.createElement('canvas');}
 const fw=Math.ceil(viewW),fh=Math.ceil(viewH);
 if(meshFogCanvas.width!==fw||meshFogCanvas.height!==fh){meshFogCanvas.width=fw;meshFogCanvas.height=fh;}
 if(meshFogCells.width!==cols||meshFogCells.height!==rows){meshFogCells.width=cols;meshFogCells.height=rows;}
 const cg=meshFogCells.getContext('2d'),img=cg.createImageData(cols,rows),px=new Uint32Array(img.data.buffer);
 for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
  const x=fx0+i,y=fy0+j;
  px[j*cols+i]=isExplored(x,y)?(bitRead(visionSolidBits,x,y)?0xff433526:0xff2b1d10):0xff180d05; // ABGR of #263543 / #101d2b / #050d18
 }
 cg.putImageData(img,0,0);
 const g=meshFogCanvas.getContext('2d');
 g.globalCompositeOperation='source-over';g.imageSmoothingEnabled=true;
 g.drawImage(meshFogCells,.5,.5,cols-1,rows-1,(fx0+.5)*T-camera.x,(fy0+.5)*T-camera.y,(cols-1)*T,(rows-1)*T);
 // sight: a round opening inside the visible disc; a hidden cell centre is farther than the
 // radius, so its nearest corner is farther than radius-0.71 and nothing hidden is uncovered
 const cx=(visionCache.cx+.5)*T-camera.x,cy=(visionCache.cy+.5)*T-camera.y,r1=Math.max(.5,visionCache.radius-.71)*T,r0=Math.max(0,r1-1.25*T);
 const hole=g.createRadialGradient(cx,cy,r0,cx,cy,r1);hole.addColorStop(0,'#000f');hole.addColorStop(1,'#0000');
 g.globalCompositeOperation='destination-out';g.fillStyle=hole;g.beginPath();g.arc(cx,cy,r1,0,Math.PI*2);g.fill();
 ctx.save();ctx.globalAlpha=fade;ctx.drawImage(meshFogCanvas,0,0);ctx.restore();
}
// Touch: the finger hides the spot being dug, so show it enlarged beside the finger.
function meshDrawLoupe(sx,sy){
 if(!meshPtr||!meshPtr.touch||!holdTarget||viewW<320||viewH<310)return;
 const x=Math.max(48,Math.min(viewW-48,sx+(sx<viewW/2?84:-84))),y=Math.max(104,sy-87);
 ctx.save();ctx.translate(x,y);ctx.beginPath();ctx.arc(0,0,39,0,Math.PI*2);
 ctx.save();ctx.clip();ctx.imageSmoothingEnabled=false;
 ctx.drawImage(cv,(sx-20)*dpr,(sy-20)*dpr,40*dpr,40*dpr,-40,-40,80,80);
 ctx.restore();ctx.strokeStyle='#172630';ctx.lineWidth=4;ctx.stroke();ctx.strokeStyle='#ffdf94';ctx.lineWidth=1.6;ctx.stroke();
 ctx.fillStyle='#fff0a8';ctx.fillRect(-1,-1,3,3);
 ctx.restore();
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
  if(aim.source==='pointer'&&!aim.hover)meshDrawLoupe(sx,sy);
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
  saveDirty:meshSaveDirty,saveFail:meshSaveFail?{...meshSaveFail}:null,savedBytes:game?.meshMineV1?.o?.length||0,pictures:meshPictures.size,crack:meshCrack.stage,stats:{...meshStats}}),
 sample:(x,y)=>meshOn()?meshCore.sample(x,y):null,
 solid:(x,y)=>meshOn()?meshSolidPoint(x,y):null,
 frac:(x,y)=>meshOn()?meshCore.tileFrac(x,y):null,
 damage:(x,y)=>meshOn()?meshCore.damage(x,y):null,
 contours:(ci,cj)=>meshOn()?meshCore.contours(ci,cj):null,
 aim:()=>meshOn()?meshAim():null,
 toScreen:(x,y)=>({x:x*T-camera.x,y:y*T-camera.y}),
 wire:on=>{meshWire=!!on;return meshWire;},
 ledger:()=>{if(!meshOn())return null;const a={};for(const k of meshLedger.kinds())a[k]=meshLedger.account(k);
  return {unit:meshLedger.UNIT,accounts:a,open:meshLedger.openCount(),openUnits:meshLedger.openTotal(),log:meshLedger.log(),saved:game.meshLedgerV1?JSON.stringify(game.meshLedgerV1).length:0};},
 rope:{path:(x,y0,y1)=>meshOn()?meshRopePath(x,y0,y1):null,sight:(x,y)=>meshOn()?meshRopeSight(x,y):null,support:a=>meshOn()?meshRopeSupport(a):null,holds:a=>meshOn()?meshRopeHolds({...a}):null},
 setEnabled:on=>{meshEnabled=!!on;return meshEnabled;},
};
