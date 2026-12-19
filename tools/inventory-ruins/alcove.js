const ruinsAlcove=(()=>{
 const T=window.THREE, X=2.58, Z=-7.55, RX=5.25, RZ=-7.55;
 const walls=[[2.34,6.34,-9.17,-8.83],[2.34,6.34,-6.27,-5.93],[6.02,6.36,-9.17,-5.93],[2.37,2.79,-8.86,-8.30],[2.37,2.79,-6.80,-6.24],[4.97,5.56,-7.84,-7.26]];
 const flag=()=>game?.archWorldV1?.starVeinFragment===true;
 const open=()=>game?.archWorldV1?.starVeinOpened===true||opening;
 let set=null,opening=false,raised=0,last=0;
 const ready=()=>!!set&&archRenderer==='three';
 const blocked=(x,z)=>walls.some(([a,b,c,d])=>x>a&&x<b&&z>c&&z<d)||(!open()||raised<.86)&&x>2.35&&x<2.80&&z>-8.31&&z<-6.79;
 const near=()=>ready()&&open()&&raised>=.86&&archPlayer.x>3.70&&Math.hypot(archPlayer.x-RX,archPlayer.z-RZ)<1.48;
 const label=()=>flag()?'도면 다시 읽기':'도면 조각 살피기';
 function reset(){opening=false;last=0;raised=open()?1:0;const note=$('archFragmentNote');note.hidden=true;$('archFragmentJournal').setAttribute('aria-expanded','false');}
 function showNote(v=true){
  $('archFragmentNote').hidden=!v;
  $('archFragmentJournal').setAttribute('aria-expanded',String(v));
 }
 function syncHud(){$('archFragmentJournal').hidden=!flag();if(!flag())showNote(false);}
 function act(){
  if(!near())return false;
  if(!flag()){
   const s=game.archWorldV1;s.starVeinOpened=true;s.starVeinFragment=true;
   if(!saveGame(true)){
    s.starVeinFragment=false;syncHud();archWorldNotify('저장하지 못했어요. 도면은 받침대에 남겨 뒀어요.');return true;
   }
  }
  syncHud();showNote();archWorldRefreshHud();return true;
 }
 $('archFragmentJournal').addEventListener('click',()=>{if(flag())showNote($('archFragmentNote').hidden);});
 $('archFragmentClose').addEventListener('click',()=>{showNote(false);$('archFragmentJournal').focus();});
 function load(st){
  if(!T||set)return;
  const room=new T.Group();room.name='Star Vein · hidden archive';st.scene.add(room);
  const m=(c,glow=0,i=0)=>new T.MeshStandardMaterial({color:c,roughness:.87,emissive:glow,emissiveIntensity:i});
  const moss=[m(0x3e5150),m(0x4e5e59),m(0x46504c),m(0x394945)], basalt=m(0x324249), lintel=m(0x65716a), bronze=m(0x92815b), floor=m(0x273e3c);
  const water=m(0x508e79,0x46c8a3,1.7), sleep=m(0x273c39);
  const cube=new T.BoxGeometry(1,1,1);
  function box(name,mat,w,h,d,x,y,z,parent=room){const mesh=new T.Mesh(cube,mat);mesh.name=name;mesh.scale.set(w,h,d);mesh.position.set(x,y,z);mesh.receiveShadow=true;parent.add(mesh);return mesh;}
  const courses=[];
  for(const [edge,[a,b,c,d]] of walls.slice(0,-1).entries()){
   const wide=b-a>d-c, count=Math.ceil((wide?b-a:d-c)/.74);
   for(let row=0;row<4;row++)for(let i=0;i<count;i++){
    const x=wide?a+(i+.5)*(b-a)/count:(a+b)*.5;
    const z=wide?(c+d)*.5:c+(i+.5)*(d-c)/count;
    const h=row===3?.37:.51;
    const block=box('salt-stained masonry',moss[(row+i*3)%4],wide?(b-a)/count-.028:b-a,h,wide?d-c:(d-c)/count-.028,x,.26+row*.49,z);
    if(edge<3&&row>0)courses.push({edge,block});
   }
  }
  for(let i=0;i<6;i++)for(let j=0;j<4;j++)box('archive paver',moss[(i+j*3)%4],.56,.032,.61,2.75+i*.58,.012,-8.54+j*.64);
  for(const side of [-1,1]){
   box('archive door rail',lintel,.44,2.08,.17,X,1.05,Z+side*.77);
   box('door rail heel',bronze,.53,.14,.23,X,.12,Z+side*.77);
  }
  const beam=box('archive lintel',lintel,.49,.23,1.76,X,2.12,Z);
  const door=new T.Group();door.position.set(X,0,Z);room.add(door);
  box('sliding stone shutter',basalt,.27,1.99,1.46,0,1,0,door);
  for(const dz of [-.46,-.23,0,.23,.46]){
   box('shutter relief',moss[1],.031,dz===0?.89:.56,.09,-.151,.98,dz,door);
  }
  box('bronze seal',bronze,.043,.26,.26,-.174,1.15,0,door).rotation.x=Math.PI*.25;
  const signal=box('archive latch glow',sleep,.043,.093,.093,-.198,1.15,0,door);signal.rotation.x=Math.PI*.25;
  box('channel to archive',floor,2.57,.026,.27,1.30,.025,Z);
  const vein=box('lit branch to archive',water,2.63,.014,.087,1.34,.042,Z);vein.visible=false;
  const inside=box('lit inset',water,1.22,.015,.064,3.32,.042,Z);inside.visible=false;
  const rail=box('archive threshold',bronze,.11,.045,1.47,X,.045,Z);
  box('archive plinth base',basalt,.65,.23,.59,RX,.115,RZ);
  box('archive plinth neck',moss[2],.47,.51,.45,RX,.47,RZ);
  box('archive plinth cap',lintel,.69,.13,.61,RX,.79,RZ);
  const sheet=new T.Group();sheet.name='Old watercourse sketch';sheet.position.set(RX,.866,RZ);sheet.rotation.y=.20;room.add(sheet);
  const paper=m(0xe4c99a,0x8f643e,.5),ink=m(0x315455),dashes=m(0x624631);
  box('torn parchment',paper,.48,.027,.38,0,.018,0,sheet);
  box('uneven parchment edge',paper,.40,.027,.10,-.012,.018,.199,sheet).rotation.y=.10;
  for(const [w,x,z,a] of [[.22,-.09,-.09,.20],[.19,.045,-.035,.70],[.16,.125,.068,1.12]])box('hand-drawn watercourse',ink,w,.009,.022,x,.034,z,sheet).rotation.y=-a;
  for(let i=0;i<5;i++)box('ink hatch',dashes,.046,.009,.011,-.15+i*.061,.034,.129,sheet);
  const beacon=new T.PointLight(0x65e8c2,0,4,2);beacon.position.set(2.15,.95,Z);room.add(beacon);
  const hearth=new T.PointLight(0xffcf85,0,4.4,2);hearth.position.set(RX,1.28,RZ+.14);room.add(hearth);
  set={door,beam,signal,vein,inside,sheet,beacon,hearth,water,sleep,camera:st.camera,courses};
 }
 function frame(solved,now,reduced){
  if(!set)return;
  if(solved&&!open()){
   opening=true;
   if(game?.archWorldV1)game.archWorldV1.starVeinOpened=true;
   saveGame(true);
  }
  const on=open(),dt=last?Math.min(.10,Math.max(0,(now-last)/1000)):0;
  last=now;
  if(reduced)raised=on?1:0;
  else raised=Math.min(1,raised+((on?1:0)-raised)*Math.min(1,dt*6));
  if(raised>.994)raised=1;
  const {door,beam,signal,vein,inside,sheet,beacon,hearth,water,sleep}=set;
  door.position.y=raised*2.04;door.visible=raised<.995;
  const pos=set.camera.position,insideView=archPlayer.x>2.76&&archPlayer.x<6.14&&archPlayer.z>-8.94&&archPlayer.z<-6.15;
  for(const {edge,block} of set.courses)block.visible=!(insideView&&(edge===0?pos.z<-9:edge===1?pos.z>-6.1:pos.x>6.2));
  beam.visible=archPlayer.x<2.80;signal.material=on?water:sleep;
  vein.visible=on;inside.visible=on;sheet.visible=on&&!flag();
  beacon.intensity=on?7.5:0;hearth.intensity=on?5.0:0;
  archRoot.dataset.alcove=!on?'sealed':raised>=.86?'open':'opening';
  archRoot.dataset.fragment=flag()?'recorded':sheet.visible?'visible':'sealed';
 }
 return {load,frame,blocked,near,act,label,reset,syncHud,open};
})();
