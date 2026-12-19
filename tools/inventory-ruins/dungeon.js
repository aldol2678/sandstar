const ruinsDungeon=(()=>{
 const T=window.THREE;
 const walls=[[-2.42,-1.86,-.62,2.9],[1.86,2.42,-.62,2.9]];
 const blocked=(x,z)=>walls.some(([a,b,c,d])=>x>a&&x<b&&z>c&&z<d);
 let state=null;
 const math=x=>Math.max(0,Math.min(1,x));
 const ease=x=>{const t=math(x);return t*t*(3-2*t);};
 const E=[0,.93],J=[0,-2.9],B=[2.60,-1.70],N=[0,-7.50];
 const route=[[E,[0,-1.90],J,[1.05,-2.90],[2.15,-1.70],B],[J,[0,-5.1],N]];
 function load(st){
  if(!T||state)return;
  let scene=st.scene;
  const level=new T.Group();level.name='Star Vein · earthwork';scene.add(level);
  const palette={shadow:0x202a2c,basalt:0x344447,ledge:0x4f5e5c,cap:0x68706a,silt:0x203737,brass:0x96794f,reed:0x687c6c};
  const mat=(color,roughness=.90,metalness=.0)=>new T.MeshStandardMaterial({color,roughness,metalness});
  const m=Object.fromEntries(Object.entries(palette).map(([k,v])=>[k,mat(v)]));
  const pavers=[0x334244,0x435250,0x495653,0x374749,0x4b5854,0x394b4a].map(x=>mat(x));
  const cube=new T.BoxGeometry(1,1,1),cyl=new T.CylinderGeometry(1,1,1,8);
  const b=(name,material,w,h,d,x,y,z,rot=0)=>{
   const q=new T.Mesh(cube,material);q.name=name;q.scale.set(w,h,d);q.position.set(x,y,z);q.rotation.y=rot;q.receiveShadow=true;level.add(q);return q;
  };
  function line(name,material,a,c,width,thick,y,offset=0,extra=0){
   const dx=c[0]-a[0],dz=c[1]-a[1],l=Math.hypot(dx,dz);if(l<.01)return;
   return b(name,material,width,thick,l+extra,(a[0]+c[0])/2+dz/l*offset,y,(a[1]+c[1])/2-dx/l*offset,Math.atan2(dx,dz));
  }
  // Uneven courses leave an unbroken original staircase and a wide walkable opening.
  for(const sign of [-1,1]){
   for(let row=0;row<4;row++)for(let j=0;j<4;j++){
    const material=pavers[(j+row*2+(sign===1?2:0))%pavers.length];
    b('damp wall course',material,.52,.5,.824,sign*(2.14+(j%2)*.026),.28+row*.50,-.19+j*.872);
   }
   b('upper stair cheek',m.cap,.65,.145,3.53,sign*2.15,2.11,1.15);
   b('lower stair cheek',m.shadow,.66,.15,3.53,sign*2.15,.075,1.15);
   b('arch foot',m.ledge,.84,.24,.69,sign*2.15,.12,-.47);
   for(let row=0;row<4;row++)b('carved tall jamb',row%2?m.ledge:m.basalt,.56,.53,.61,sign*2.15,.52+row*.52,-.47);
   b('jamb impost',m.cap,.72,.23,.68,sign*2.15,2.33,-.47);
   b('jamb bronze band',m.brass,.60,.048,.68,sign*2.15,1.60,-.47);
  }
  const lintel=b('fallen-water lintel',m.ledge,4.82,.40,.60,0,2.65,-.47);
  const trim=b('lintel lip',m.cap,4.85,.12,.64,0,2.89,-.47);
  const carving=[];for(let k=-4;k<=4;k++)carving.push(b('lintel glyph',k===0?m.brass:m.shadow,.045+(k===0?.05:0),.105,.018,k*.28,2.67,-.155));
  // The trough sits below its low raised edge; neither affects the original movement height.
  const beds=[],lit=[],joins=[],darkLumen=new T.MeshStandardMaterial({color:0x1c3635,roughness:.56,metalness:.05,emissive:0x113e3a,emissiveIntensity:.32});
  const wet=new T.MeshStandardMaterial({color:0x225b55,roughness:.42,metalness:.07,emissive:0x16897d,emissiveIntensity:1.48});
  for(let k=0;k<route.length;k++)for(let j=0;j<route[k].length-1;j++){
   const a=route[k][j],c=route[k][j+1];
   line('silt bed',m.silt,a,c,.30,.016,.026,0,.044);
   for(const side of [-1,1])line('low flumed kerb',j%2?m.ledge:m.basalt,a,c,.073,.052,.047,side*.184,.025);
   const f=line('water vein',k===0?darkLumen:wet,a,c,k===0?.082:.145,.018,.037,0,.05);(k===0?beds:lit).push(f);if(k===0&&j>=2)joins.push(f);
   if(k===1)f.visible=false;
   const len=Math.hypot(c[0]-a[0],c[1]-a[1]);
   for(const side of [-1,1])for(let n=0;n<Math.ceil(len/.47);n++){
    const u=(n+.35)*.47/len;if(u>=1)continue;
    const aa=[a[0]+(c[0]-a[0])*u,a[1]+(c[1]-a[1])*u];
    const vv=[aa[0]+(c[0]-a[0])*.013,aa[1]+(c[1]-a[1])*.013];
    line('stone course seam',m.shadow,aa,vv,.12,.006,.075,side*.17);
   }
  }
  for(const a of [E,J,[0,-5.1],N,[1.05,-2.90],[2.15,-1.70]])b('channel elbow',m.silt,.30,.017,.30,...[a[0],.027,a[1]]);
  const joint=b('lit branch bend',wet,.15,.015,.15,0,.043,-5.1);joint.visible=false;lit.push(joint);
  // Irregular matte slabs, with enough negative space to see the circular dial.
  for(let j=0;j<8;j++)for(let i=-5;i<=5;i++){
   const x=i*.83+((j%2)*.24),z=.56-j*.66;
   if(Math.abs(x)<.33||Math.hypot(x-3.55,z+1.70)<1.06||((i<0)&&(j>4)&&(i%3===0)))continue;
   b('flaked path tile',pavers[(i+11+j*2)%pavers.length],.777,.030,.608,x,.014,z,((j*23+i*11)%7)*.006);
  }
  function lamp(x,z,height,power,color){
   b('iron wall bracket',m.shadow,.26,.42,.31,x,height-.19,z);
   const q=new T.Mesh(cyl,m.brass);q.scale.set(.16,.09,.16);q.position.set(x,height,z);level.add(q);
   const core=new T.Mesh(new T.OctahedronGeometry(.12),new T.MeshBasicMaterial({color}));core.scale.y=1.7;core.position.set(x,height+.135,z);level.add(core);
   const l=new T.PointLight(color,power,5.1,2);l.position.set(x,height+.26,z+.10);level.add(l);
  }
  lamp(-1.83,.25,1.47,8,0xffb86d);lamp(1.83,.25,1.47,8,0xffb86d);
  lamp(-3.46,-3.30,.48,5.2,0x72c4b5);lamp(3.97,-3.21,.48,6.0,0xffbd7c);
  const north=new T.PointLight(0x5ee6c9,0,5.5,2);north.position.set(0,1.08,N[1]);level.add(north);
  const glyph=new T.Group(); glyph.position.set(0,.065,N[1]);level.add(glyph);
  const glyphMat=new T.MeshStandardMaterial({color:0x887854,roughness:.66,emissive:0x0b3f35,emissiveIntensity:.14});
  const gm=new T.BoxGeometry(.075,.018,.61);
  for(const a of [0,Math.PI*.5,Math.PI*.25,-Math.PI*.25]){
   const r=new T.Mesh(gm,glyphMat);r.rotation.y=a;if(a!==0&&a!==Math.PI*.5)r.scale.z=.58;glyph.add(r);
  }
  const points=[];
  for(let i=0;i<9;i++){
   const q=new T.Mesh(new T.BoxGeometry(.085,.020,.16),new T.MeshBasicMaterial({color:0x94f6dc}));q.position.set(0,.055,-3.2-i*.47);q.visible=false;level.add(q);points.push(q);
  }
  state={lintel,trim,carving,north,glyphMat,lit,points,beds,joins,wet,darkLumen};archRoot.dataset.dungeon='ready';
 }
 function apply(st,target){
  if(!state)return;
  const x=archPlayer.x,z=archPlayer.z,busy=sandDial.busy();
  // Low camera only at the foot and in the first hall. Input still uses the original world yaw.
  const low=ease((6.5-z)/5)*ease((z+12)/4);
  const k=low*.84, a=archYaw;
  const r=archW/archH<1?5.9:5.65,y=ruinsWalkFloor(x,z,false);
  st.camera.position.lerp(new T.Vector3(x+Math.sin(a)*r,y+3.46,z+Math.cos(a)*r),k);
  st.camera.lookAt(new T.Vector3(...target).lerp(new T.Vector3(x-.86*Math.sin(a),y+.52,z-2.65*Math.cos(a)),k));
  if(!busy){st.camera.fov=T.MathUtils.lerp(st.camera.fov,archW/archH<1?57:54,k);st.camera.updateProjectionMatrix();}
  // A reverse/overhead camera may look through the arch. Cut the lintel rather than cover the player.
  const dz=st.camera.position.z-z;
  const crossing=dz?(-.47-z)/dz:-1;
  const ix=x+(st.camera.position.x-x)*crossing, iy=y+1.16+(st.camera.position.y-y-1.16)*crossing;
  const cut=crossing>0&&crossing<1&&Math.abs(ix)<2.5&&iy>2.33&&iy<3.05;
  state.lintel.visible=state.trim.visible=!cut;for(const rune of state.carving)rune.visible=!cut;
 }
 function flow(turn,now,reduced){
  if(!state)return;
  const on=Math.round(turn)%4===3&&Math.abs(turn-Math.round(turn))<.0001;
  for(const f of state.lit)f.visible=on;for(const f of state.joins)f.material=on?state.wet:state.darkLumen;
  state.north.intensity=on?9:0;state.glyphMat.emissiveIntensity=on?1.9:.14;
  for(let i=0;i<state.points.length;i++){
   const q=state.points[i];q.visible=on&&!reduced;
   if(q.visible)q.position.z=-3.08-((i*.46+now*.00112)%4.25);
  }
  archRoot.dataset.waterRoute=on?'north':'dry';
 }
 return {load,apply,flow,blocked};
})();
