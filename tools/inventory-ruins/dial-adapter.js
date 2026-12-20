const sandDial=(()=>{
 const T=window.THREE;
 /* DIAL_KINEMATICS */
 const X=3.55,Z=-1.70, W=.55, location={x:X,z:Z};
 let set=null, state=null, revolutions=0, last=0;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const radial=(x,z)=>Math.hypot(x-X,z-Z);
 const ready=()=>!!(set&&archRenderer==='three');
 function load(st){
  if(!T||!window.GLTFLoader||set)return;
  const l=new window.GLTFLoader();
  const parse=b=>l.parseAsync(Uint8Array.from(atob(b),ch=>ch.charCodeAt(0)).buffer,'');
  Promise.all([parse(/* HERO_GLB */),parse(/* RING_GLB */)]).then(([g,d])=>{
   const player=g.scene, rim=d.scene, rotator=new T.Group(), floor=ruinsWalkFloor(X,Z,false);
   player.name='sandstar-ruins-hero';player.scale.setScalar(.86);player.visible=false;player.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;o.frustumCulled=false;}});
   let b=new T.Box3().setFromObject(rim),v=b.getSize(new T.Vector3());rim.scale.multiplyScalar(1.89/Math.max(v.x,v.z));b=new T.Box3().setFromObject(rim);const c=b.getCenter(new T.Vector3());
   rim.position.sub(new T.Vector3(c.x,b.min.y,c.z));rim.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;}});
   rotator.position.set(X,floor,Z);rotator.add(rim);
   const contact=makeContact(player,{x:X,z:Z,floor});
   const mixer=new T.AnimationMixer(player),actions={};for(const name of ['Idle','Walk','TurnDial']){
    const clip=g.animations.find(a=>a.name===name);if(!clip){if(name==='Idle')continue;throw new Error(name);}
    actions[name]=mixer.clipAction(clip).setLoop(name==='Idle'?T.LoopRepeat:T.LoopOnce,name==='Idle'?Infinity:1);actions[name].clampWhenFinished=name!=='Idle';
   }
   const glow=new T.PointLight(0xffd8a3,3.6,5.8,2);glow.position.set(X+.85,1.8+floor,Z+1);
   st.scene.add(rotator,player,glow);set={player,rim,rotator,contact,mixer,actions,mode:'',floor,position:null,yaw:null,phase:0};archRoot.dataset.dialReady='yes';
   if(archWorldActive)archWorldRefreshHud();
  }).catch(e=>{archRoot.dataset.dialReady='unavailable';console.warn('Ruins dial unavailable',e.message);});
 }
 const near=()=>ready()&&radial(archPlayer.x,archPlayer.z)<=2.02;
 const blocked=(x,z)=>ready()&&radial(x,z)<.84;
 function act(){
  if(!near()||state)return false;
  if(reduced.matches){revolutions++;archWorldRefreshHud();return true;}
  const x=archPlayer.x,z=archPlayer.z,dial=dialPlan(x-X,z-Z+RING_Z),clipDuration=set.actions.TurnDial.getClip().duration;
  state={x,z,dial,clipDuration,duration:clipDuration+2*dial.approach,start:performance.now(),before:revolutions,time:0};
  last=state.start;archWorldClearInput();archWorldRefreshHud();return true;
 }
 function clear(){
  state=null;
  if(set){set.player.visible=false;for(const a of Object.values(set.actions))a.stop();set.mode='';set.position=null;set.yaw=null;set.phase=0;last=0;}
 }
 function roam(st,now){
  const {player,mixer,actions,position}=set;
  const {x,z}=archPlayer;
  const dx=position?x-position.x:0,dz=position?z-position.z:0,dist=Math.hypot(dx,dz);
  const moving=dist>.001&&dist<.8;
  if(moving){
   set.yaw=Math.atan2(dx,dz);
   set.phase=(set.phase+dist/W)%1;
  }
  set.position={x,z};
  player.visible=true;st.playerGroup.visible=false;
  player.position.set(x,ruinsWalkFloor(x,z,false),z);
  player.rotation.y=set.yaw??archYaw+Math.PI;
  const mode=moving?'roam-walk':'roam-idle', a=moving?actions.Walk:(actions.Idle??actions.Walk);
  if(set.mode!==mode){mixer.stopAllAction();a.reset().play();set.mode=mode;}
  a.paused=moving||!actions.Idle;
  if(a.paused)a.time=moving?set.phase*a.getClip().duration:0;
  mixer.update(last?Math.min(.05,Math.max(0,(now-last)/1000)):0);last=now;
 }
 function prepare(st,baseTarget){
  if(!ready())return null;
  const {player,rim,rotator,contact,mixer,actions,floor}=set;
  const now=performance.now();
  if(state && (state.time=(now-state.start)/1000)>=state.duration){
   revolutions=state.before+1;clear();archWorldClearInput();archWorldRefreshHud();
  }
  let f=null,restore=null;
  if(state){
   const g=state;f=dialTiming(g);
   set.position=null;
   player.visible=true;st.playerGroup.visible=false;
   player.position.set(g.x-g.dial.nx*f.shift,floor,g.z-g.dial.nz*f.shift);
   player.rotation.y=Math.atan2(-g.dial.nx,-g.dial.nz);
   const mode=f.step?'Walk':'TurnDial',a=actions[mode];
   if(set.mode!==mode){mixer.stopAllAction();a.reset().play();set.mode=mode;}
   a.paused=true;a.time=(f.step?(f.shift/W)%1:f.p)*a.getClip().duration;
   mixer.update(Math.min(.05,Math.max(0,(now-last)/1000)));last=now;
   const angle=g.before+f.spin;rotator.rotation.y=-angle*Math.PI/2;
   archRoot.dataset.dialTurns=angle.toFixed(4);
   archRoot.dataset.dialContact=String(f.touching);
   if(!f.step&&f.weight>0){
    rotator.updateWorldMatrix(true,true);player.updateWorldMatrix(true,true);
    restore=contact(g.dial,f,rim);archRoot.dataset.dialError=restore.error.toFixed(6);
   }
   const w=f.camera, nx=g.dial.nx,nz=g.dial.nz;
   const side=archW/archH<1?1.60:1.8, depth=archW/archH<1?2.95:1.92;
   st.camera.position.lerp(new T.Vector3(X+nx*depth+nz*side,floor+(archW/archH<1?2.07:1.86),Z+nz*depth-nx*side),w);
   st.camera.lookAt(new T.Vector3(...baseTarget).lerp(new T.Vector3(X+nx*.48,floor+.54,Z+nz*.48),w));
   st.camera.fov=T.MathUtils.lerp(st.camera.fov,archW/archH<1?70:48,w);st.camera.updateProjectionMatrix();
  }else{
   roam(st,now);rotator.rotation.y=-revolutions*Math.PI/2;
   archRoot.dataset.dialTurns=String(revolutions);archRoot.dataset.dialContact='false';archRoot.dataset.dialError='';
  }
  return restore;
 }
 return {load,ready,near,blocked,act,prepare,clear,busy:()=>!!state,location};
})();
