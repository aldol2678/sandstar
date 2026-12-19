import * as T from 'three';
export const RIM=.855, RING_Z=.45, STANCE=1.060;
const HOLD=.34, END=.75, CONTACT_AT=.37, RELEASE_AT=.70;
const v=()=>new T.Vector3();
const clamp=x=>T.MathUtils.clamp(x,0,1);
const ease=x=>{const t=clamp(x);return t*t*(3-2*t);};
export function dialPlan(x,z){
 const r=Math.hypot(x,z-RING_Z);
 return {nx:x/r,nz:(z-RING_Z)/r,distance:Math.max(0,r-STANCE),approach:r-STANCE>.22?(r-STANCE)/1.24:0};
}
export function dialTiming(g){
 const t=g.time, a=g.dial.approach, main=g.clipDuration, p=clamp((t-a)/main);
 const stepping=a>0&&(t<a||t>a+main);
 const shift=stepping?g.dial.distance*(t<a?clamp(t/a):1-clamp((t-a-main)/a)):g.dial.distance*(a>0?1:ease(p/.28)*ease((1-p)/.24));
 return {p,shift,step:stepping,weight:ease((p-.08)/(HOLD-.08))*ease((.97-p)/(.97-END)),
  camera:ease(t/.36)*ease((g.duration-t)/.35),spin:ease((p-CONTACT_AT)/(RELEASE_AT-CONTACT_AT)),
  touching:p>=CONTACT_AT&&p<=RELEASE_AT};
}
export function makeContact(avatar){
 const find=n=>avatar.getObjectByName(n.replace('.',''))??avatar.getObjectByName(n);
 const pelvis=find('Pelvis'), chest=find('Chest');
 const sides=['L','R'].map(s=>[ ['UpperArm','Forearm','Hand'].map(n=>find(n+'.'+s)), ['Thigh','Shin','Foot'].map(n=>find(n+'.'+s)) ]);
 if(!pelvis||!chest||sides.flat(2).some(o=>!o))throw Error('Missing dial contact bones');
 const patched=[pelvis,chest,...sides.flat(2)];
 const q=new T.Quaternion(), inv=new T.Quaternion(), rot=new T.Quaternion();
 function aim(bone,child,end){
  const o=bone.getWorldPosition(v()), orig=child.getWorldPosition(v()).sub(o).normalize(), dir=end.clone().sub(o).normalize();
  const a=bone.getWorldQuaternion(q);rot.setFromUnitVectors(orig,dir).multiply(a);
  bone.parent.getWorldQuaternion(inv).invert();bone.quaternion.copy(inv.multiply(rot));bone.updateWorldMatrix(true,true);
 }
 function solve(chain,target,pole){
  const [upper,lower,tip]=chain, h=upper.getWorldPosition(v()), j=lower.getWorldPosition(v()), k=tip.getWorldPosition(v());
  const a=h.distanceTo(j),b=j.distanceTo(k), d=target.clone().sub(h), l=T.MathUtils.clamp(d.length(),Math.abs(a-b)+.00003,a+b-.00003), u=d.normalize();
  const along=(a*a+l*l-b*b)/(2*l), bend=pole.clone().addScaledVector(u,-pole.dot(u)).normalize();
  const mid=h.clone().addScaledVector(u,along).addScaledVector(bend,Math.sqrt(Math.max(0,a*a-along*along)));
  aim(upper,lower,mid);aim(lower,tip,target);
  return tip.getWorldPosition(v()).distanceTo(target);
 }
 const downRay=new T.Raycaster(v(),new T.Vector3(0,-1,0),0,1.5);
 return function pose(d,f,rim){
  const saved=patched.map(o=>[o.position.clone(),o.quaternion.clone()]);
  const n=new T.Vector3(d.nx,0,d.nz), tangent=new T.Vector3(n.z,0,-n.x), feet=sides.map(x=>[x[1][2].getWorldPosition(v()),x[1][2].getWorldQuaternion(new T.Quaternion())]);
  // Lower the hips without moving planted boots; upper-body action tracks stay on the original rig.
  const world=pelvis.getWorldPosition(v());world.y-=.280*f.weight;
  pelvis.position.copy(pelvis.parent.worldToLocal(world));pelvis.updateWorldMatrix(true,true);
  chest.getWorldQuaternion(q);rot.setFromAxisAngle(tangent.clone().negate(),.72*f.weight).multiply(q);
  chest.parent.getWorldQuaternion(inv).invert();chest.quaternion.copy(inv.multiply(rot));chest.updateWorldMatrix(true,true);
  let worst=0;
  for(let i=0;i<2;i++){
   const [arms,legs]=sides[i], [ankle,footQ]=feet[i];solve(legs,ankle,n.clone().negate());
   legs[2].parent.getWorldQuaternion(inv).invert();legs[2].quaternion.copy(inv.multiply(footQ));legs[2].updateWorldMatrix(true,true);
   const shoulder=arms[0].getWorldPosition(v()).sub(avatar.getWorldPosition(v()));
   const side=shoulder.dot(tangent)>0?1:-1;
   const phi=side*.183-.13*(2*f.spin-1);
   const at=v().addScaledVector(n,RIM*Math.cos(phi)).addScaledVector(tangent,RIM*Math.sin(phi));at.z+=RING_Z;
   downRay.ray.origin.set(at.x,1.2,at.z);
   const surface=downRay.intersectObject(rim,true)[0]?.point.y??.39;
   at.y=surface+.041;
   const goal=arms[2].getWorldPosition(v()).lerp(at,f.weight);
   const error=solve(arms,goal,new T.Vector3(tangent.x*side,-.80,tangent.z*side));
   worst=Math.max(worst,error);
  }
  return {error:worst,restore(){patched.forEach((o,i)=>{o.position.copy(saved[i][0]);o.quaternion.copy(saved[i][1]);});avatar.updateWorldMatrix(true,true);}};
 };
}
