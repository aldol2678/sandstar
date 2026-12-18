// Local loops from the build. Uses the existing SFX gain and preference rather than a second volume setting.
const fwAmbientAvailable=/* FISH_AMBIENT */ false;
const fwAmbient={wanted:'',active:'',node:null,gain:null,slot:new Map(),starts:0};
function fwAmbientTarget(){
 if(!fwAmbientAvailable||!fishingWorldActive||document.hidden||!sfxState.enabled||sfxState.volume<=0||ssIsTitle())return '';
 const k=ssRiverIsOpen?ssRiver.spot:fishingWorldNearSpot();
 return k==='B'||k==='C'?k:'';
}
function fwAmbientFade(){
 const {node,gain}=fwAmbient;fwAmbient.node=null;fwAmbient.gain=null;fwAmbient.active='';
 if(!node)return;
 const now=sfxState.ctx.currentTime;
 try{gain.gain.cancelScheduledValues(now);gain.gain.setTargetAtTime(0,now,.052);node.stop(now+.25);}catch(_){}
}
function fwAmbientFetch(k,ctx){
 if(fwAmbient.slot.has(k))return fwAmbient.slot.get(k);
 const work=fetch('/fishing-s1/ambience-v01/'+k.toLowerCase()+'.mp3')
  .then(r=>{if(!r.ok)throw Error('ambient asset');return r.arrayBuffer()})
  .then(b=>ctx.decodeAudioData(b))
  .catch(()=>null);
 fwAmbient.slot.set(k,work);return work;
}
function fwAmbientLevel(){return ssRiverIsOpen&&(ssRiver.phase==='bite'||ssRiver.phase==='fight')?.30:.48;}
function fwAmbientSync(){
 const k=fwAmbientTarget(),ctx=sfxState.ctx;
 if(!k){
  fwAmbient.wanted='';
  if(fwAmbient.node)fwAmbientFade();
  return;
 }
 if(!ctx||ctx.state!=='running'||!sfxState.master)return;
 if(fwAmbient.active===k&&fwAmbient.gain){
  const g=fwAmbient.gain.gain,v=fwAmbientLevel();
  if(fwAmbient.gain.target!==v){g.setTargetAtTime(v,ctx.currentTime,.09);fwAmbient.gain.target=v;}
  return;
 }
 if(fwAmbient.wanted===k)return;
 fwAmbient.wanted=k;fwAmbientFade();
 fwAmbientFetch(k,ctx).then(buffer=>{
  if(!buffer||fwAmbient.wanted!==k||fwAmbientTarget()!==k||ctx.state!=='running'||fwAmbient.active===k)return;
  const node=ctx.createBufferSource(),gain=ctx.createGain();node.buffer=buffer;node.loop=true;
  gain.gain.value=0;node.connect(gain);gain.connect(sfxState.master);
  node.onended=()=>{node.disconnect();gain.disconnect();};
  try{node.start();gain.target=fwAmbientLevel();gain.gain.setTargetAtTime(gain.target,ctx.currentTime,.12);
      fwAmbient.node=node;fwAmbient.gain=gain;fwAmbient.active=k;fwAmbient.starts++;}
  catch(_){node.disconnect();gain.disconnect();}
 });
}
document.addEventListener('visibilitychange',fwAmbientSync);
