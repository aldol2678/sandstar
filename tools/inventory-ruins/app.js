(() => {
"use strict";
const bridge=window.frameElement?.ssInventoryBridge;
if(!bridge){document.querySelector('.hint').textContent='흙별 게임 안에서 열어 주세요.';return;}
const snap=bridge.read();
const items=snap.items;
const traits=[
 {id:'dig',name:'광부의 손',tag:'해금됨',note:'광맥을 살피는 기본 기술.'},
 {id:'light',name:'별빛 등불',tag:'선택 가능',note:'깊은 곳에서 조사 지점을 찾기 쉬워져.'},
 {id:'guard',name:'굳건한 발',tag:'잠김',note:'예시 조건 · Lv. 3 해금',locked:true},
 {id:'star',name:'별맥 감각',tag:'선택 가능',note:'희귀한 광맥의 흔적을 더 잘 읽어.'},
 {id:'leaf',name:'잔빛 걸음',tag:'잠김',note:'예시 조건 · Lv. 4 해금',locked:true}
];
const filters=[{id:'all',name:'전체'},{id:'gear',name:'장비'},{id:'material',name:'재료'},{id:'relics',name:'유물',category:'relic'}];
const filterCategory=o=>o.category||o.id;
const model=makeBoardState({bag:items,traits},'bag',{categoryPage:'bag',categories:filters.map(filterCategory),pageSize:6});
const canvas=document.querySelector('canvas'), overlay=document.querySelector('#overlay'), access=document.querySelector('#keyboard');
const label=document.querySelector('#name'),badge=document.querySelector('#kind'),desc=document.querySelector('#desc');
const reduce=matchMedia('(prefers-reduced-motion: reduce)');
const KEYS=['bag','traits',...filters.map(o=>o.id),...items.map(o=>o.id),...traits.map(o=>o.id)], idNum=k=>k?KEYS.indexOf(k)+1:0;
const palette={wood:'#a1602c',edge:'#bc7b3c',frame:'#754520',darkwood:'#49301d', socket:'#57351f', gold:'#d8a34f', white:'#e6d5a1',char:'#414c47',mint:'#9ef4ca',gray:'#74745c',stone:'#8d9377',stoneDark:'#4c574b',leaf:'#717f49'};
const S=1.135, pos={bag:[-.42,.856],traits:[.42,.856],all:[-.607,.502],gear:[-.202,.502],material:[.202,.502],relics:[.607,.502],dig:[-.47,.35],light:[.47,.35],guard:[-.58,-.37],star:[0,-.37],leaf:[.58,-.37]};
const gridPos=i=>[(i%3-1)*.543,i<3?.116:-.365];
function slotPos(id,nodes=model.get().items){const i=nodes.findIndex(o=>o.id===id);return i<0?null:gridPos(i);}
const tabs=[{id:'bag',name:'인벤토리'},{id:'traits',name:'프로필'}];
function showFallback(reason){document.body.classList.add('fallback');document.querySelector('.hint').textContent=reason; announce();}
let gl=null;try{if(!location.search.includes('fallback=1'))gl=canvas.getContext('webgl',{alpha:true,antialias:true,depth:true,premultipliedAlpha:false});}catch{}
let focus=null,hover=null,pointer=null,frame=0,limit=0,lifts=new Map(), fault=false;
let focusButtons=new Map();
function openOrSelect(k){if(k==='traits')return bridge.profile();const filter=filters.find(o=>o.id===k);return filter?model.filter(filterCategory(filter)):tabs.some(x=>x.id===k)?model.open(k):model.select(k)}
function pressed(k,s){return k===s.page||k===s.id||(s.page==='bag'&&filters.some(o=>o.id===k&&filterCategory(o)===s.category));}
function rebuildAccess(){
 const active=document.activeElement?.dataset?.key;access.replaceChildren();focusButtons=new Map();
 const s=model.get();
 for(const o of tabs.concat(s.page==='bag'?[...filters,...s.items]:s.items)){
  const b=document.createElement('button');b.type='button';b.dataset.key=o.id;
  b.textContent=o.name+(o.qty?' ×'+o.qty:'')+(o.locked?' (잠김)':'');
  b.onclick=()=>openOrSelect(o.id);
  b.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();openOrSelect(o.id);}});
  b.onfocus=()=>{focus=b.matches(':focus-visible')?o.id:null;kick();};b.onblur=()=>{focus=null;kick()};
  b.setAttribute('aria-pressed',String(pressed(o.id,s)));
  access.append(b);focusButtons.set(o.id,b);
 }
 if(active)focusButtons.get(active)?.focus({preventScroll:true});
}
let currentPage='';
function announce(){
 const s=model.get(); const entry=s.entry||{};
 const view=s.page+':'+s.category+':'+s.num;if(view!==currentPage){currentPage=view;hover=null;rebuildAccess();}
 for(const [k,b] of focusButtons)b.setAttribute('aria-pressed',String(pressed(k,s)));
 label.textContent=entry.name||'보유한 아이템이 없어요';badge.textContent=entry.id?'보유 ×'+entry.qty:'빈 칸';desc.textContent=entry.tool===snap.tool?'현재 사용 중':entry.note||'';
 const equip=document.querySelector('#equip');equip.hidden=!entry.tool; equip.disabled=!entry.tool||entry.tool===snap.tool;
 equip.textContent=equip.disabled?'사용 중':'장착';
 const pp=document.querySelector('#pages');pp.hidden=s.pages===1;
 document.querySelector('#prev').disabled=s.num<=1;document.querySelector('#next').disabled=s.num>=s.pages;
 document.querySelector('#page-count').textContent=s.num+' / '+s.pages;

 kick();
}
model.watch(announce);
document.querySelector('#prev').onclick=()=>model.step(-1);
document.querySelector('#next').onclick=()=>model.step(1);
document.querySelector('#equip').onclick=()=>{const t=model.get().entry?.tool;if(!t)return;if(bridge.equip(t))snap.tool=t;announce();};
document.querySelector('#close').onclick=()=>bridge.close();
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!e.repeat){e.preventDefault();bridge.close();}});

if(!gl){showFallback('이 브라우저에선 3D를 열 수 없어 버튼 목록으로 보여줘요.');return;}
const V=`
attribute vec3 p,n,col;attribute float ident,style;
varying vec3 normal,paint,where;varying float key,material;uniform vec4 angle;
void main(){
 float xx=p.x*angle.z+p.z*angle.w; float zz=p.z*angle.z-p.x*angle.w;
 float yy=p.y*angle.x+zz*angle.y;
 float depth=zz*angle.x-p.y*angle.y;
 gl_Position=vec4(xx/1.135,(yy-.055)/1.135,-depth*.74,1.);
 normal=n;paint=col;where=p;key=ident;material=style;
}`;
const F=`
precision mediump float;varying vec3 normal,paint,where;varying float key,material;uniform float hit;
void main(){
 if(material>3.6){if(hit>.5 || paint.r<.012)discard;gl_FragColor=vec4(.115,.075,.039,pow(paint.r,1.45));return;}
 if(hit>.5){gl_FragColor=vec4(key/255.,0.,0.,1.);return;}
 float diff=max(0.,dot(normalize(normal),normalize(vec3(-.68,.76,.81))));
 float shade=.44+.76*diff+.08*max(0.,dot(normalize(normal),normalize(vec3(.8,-.1,.34))));
 float grain=0.;
 if(material>.5&&material<1.5){
  float g=sin(where.y*80.+6.*sin(where.x*.8+where.y*4.)+2.*sin(where.x*5.2));
  grain=.041*g+.024*sin(where.y*199.+where.x*1.3);
 } else if(material>1.5&&material<2.5){
  grain=.030*sin(where.x*16.+where.y*23.)+.022*sin(where.y*70.-where.x*29.);
 } else if(material>2.5){shade=.93+.22*diff;}
 float vign=1.-.07*abs(where.x)-.04*abs(where.y);
 gl_FragColor=vec4(clamp(paint*(shade+grain)*vign,0.,1.),1.);
}`;
function shader(type,src){const x=gl.createShader(type);gl.shaderSource(x,src);gl.compileShader(x);if(!gl.getShaderParameter(x,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(x));return x}
let pr,buf,fb,tex,dep,uh,ua;
try{
 pr=gl.createProgram();gl.attachShader(pr,shader(gl.VERTEX_SHADER,V));gl.attachShader(pr,shader(gl.FRAGMENT_SHADER,F));gl.linkProgram(pr);
 if(!gl.getProgramParameter(pr,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(pr));
 gl.useProgram(pr);buf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buf);
 for(const [name,n,offset] of [['p',3,0],['n',3,3],['col',3,6],['ident',1,9],['style',1,10]]){const ai=gl.getAttribLocation(pr,name);gl.enableVertexAttribArray(ai);gl.vertexAttribPointer(ai,n,gl.FLOAT,false,44,offset*4);}
 uh=gl.getUniformLocation(pr,'hit');ua=gl.getUniformLocation(pr,'angle');fb=gl.createFramebuffer();tex=gl.createTexture();dep=gl.createRenderbuffer();
 gl.disable(gl.DITHER);gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);
}catch(e){console.warn(e);fault=true;showFallback('3D 초기화가 안 되어 버튼 목록으로 보여줘요.');return;}
canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();fault=true;cancelAnimationFrame(frame);frame=0;showFallback('그래픽 연결이 끊겨 버튼 목록으로 전환했어요. 3D를 다시 보려면 새로고침하세요.');});
const rgb=new Map();function color(hex){if(!rgb.has(hex)){const n=parseInt(hex.slice(1),16);rgb.set(hex,[(n>>16)/255,(n>>8&255)/255,(n&255)/255]);}return rgb.get(hex);}
let data=[], hits=0, total=0;
function tri(a,b,c,col,k=0,m=0){const x=b[0]-a[0],y=b[1]-a[1],z=b[2]-a[2],u=c[0]-a[0],v=c[1]-a[1],w=c[2]-a[2],N=[y*w-z*v,z*u-x*w,x*v-y*u];const h=Math.hypot(...N);if(h<1e-8)return;const norm=N.map(x=>x/h);const cc=color(col);for(const p of [a,b,c]){data.push(...p,...norm,...cc,k,m);}}
function quad(a,b,c,d,col,k,m){tri(a,b,c,col,k,m);tri(a,c,d,col,k,m)}
function oct(x,y,w,h,r,z,t=0){let a=w/2,b=h/2;let r1=Math.min(r,a*.99,b*.99);const ct=Math.cos(t),st=Math.sin(t);return [[-a+r1,-b],[a-r1,-b],[a,-b+r1],[a,b-r1],[a-r1,b],[-a+r1,b],[-a,b-r1],[-a,-b+r1]].map(([u,v])=>[x+u*ct-v*st,y+u*st+v*ct,z]);}
function sides(a,b,col,k,m){for(let i=0;i<a.length;i++){let j=(i+1)%a.length;quad(a[i],a[j],b[j],b[i],col,k,m);} }
function inside(a,b,col,k,m){for(let i=0;i<a.length;i++){let j=(i+1)%a.length;quad(a[i],b[i],b[j],a[j],col,k,m);} }
function disk(a,x,y,z,col,k,m){for(let i=0;i<a.length;i++){let j=(i+1)%a.length;tri([x,y,z],a[i],a[j],col,k,m);}}
function block(x,y,z,w,h,depth,cr,col,k=0,m=0,turn=0,edge=col){
 const bevel=Math.min(depth*.55,w*.1,h*.1);
 const a=oct(x,y,w,h,cr,z,turn),b=oct(x,y,w,h,cr,z+depth-bevel,turn),c=oct(x,y,w-bevel*1.7,h-bevel*1.7,cr*.87,z+depth,turn);
 sides(a,b,col,k,m);sides(b,c,edge,k,m);disk(c,x,y,z+depth,col,k,m);
}
function tray(x,y,w,h,z,col,shadow,k,active){const depth=.132;
 const o0=oct(x,y,w,h,.068,z),o1=oct(x,y,w,h,.068,z+depth-.019),o2=oct(x,y,w-.027,h-.027,.061,z+depth+.010);
 const i0=oct(x,y,w-.064,h-.064,.050,z+depth+.010),i1=oct(x,y,w-.107,h-.107,.036,z+.013);
 sides(o0,o1,col,k,1);sides(o1,o2,active?'#51af8a':'#997046',k,active?3:1);
 inside(o2,i0,active?palette.mint:'#815732',k,active?3:1);inside(i0,i1,shadow,k,1);
 disk(i1,x,y,z+.013,'#392619',k,1);
}
function shadeDrop(x,y,z,width,height,opacity,turn=0){
 const ct=Math.cos(turn),st=Math.sin(turn),rings=[[0,opacity],[.47,opacity*.87],[.72,opacity*.46],[1,0]],dn=24;
 const out=(scale,alpha,i)=>{const p=i/dn*Math.PI*2,u=Math.cos(p)*width*scale,v=Math.sin(p)*height*scale;
 return [x+u*ct-v*st,y+u*st+v*ct,z,0,0,1,alpha,0,0,0,4];};
 for(let j=1;j<rings.length;j++)for(let i=0;i<dn;i++){
  const a=out(...rings[j-1],i),b=out(...rings[j],i),c=out(...rings[j],i+1),d=out(...rings[j-1],i+1);
  data.push(...a,...b,...c,...a,...c,...d);
 }
}
function rock(x,y,z,w,h,d,col,k,spin=0){
 const a=oct(x,y,w*.86,h*.88,.06,z,spin),b=oct(x,y,w,h,.07,z+d*.45,spin+.14),c=oct(x-w*.10,y+h*.065,w*.64,h*.64,.05,z+d*.87,spin-.05);
 sides(a,b,col,k,2);sides(b,c,col,k,2);for(let i=0;i<c.length;i++){let j=(i+1)%c.length;tri([x+w*.03,y+h*.03,z+d],c[i],c[j],col,k,2);}
}
function line(x,y,X,Y,z,w,d,col,k=0,m=0){
 block((x+X)/2,(y+Y)/2,z,Math.hypot(X-x,Y-y)+w*.46,w,d,w*.28,col,k,m,Math.atan2(Y-y,X-x));
}
function icon(key,x,y,z,k){
 const L=(a,b,c,d,w,co=palette.white)=>line(x+a,y+b,x+c,y+d,z,w,.021,co,k);
 const B=(a,b,w,h,co,t=0)=>block(x+a,y+b,z,w,h,.028,.028,co,k,0,t);
 switch(key){
 case 'dig':case 'pick':
  L(-.078,-.113,.07,.075,.052,'#b07635');
  L(-.098,.069,-.042,.126,.049,palette.gold);L(-.042,.126,.055,.132,.053,palette.gold);L(.055,.132,.129,.060,.050,palette.gold);
  break;
 case 'light':
  B(0,-.045,.15,.187,'#3b3a2b');block(x,y-.047,z+.029,.106,.118,.011,.014,'#e5a94f',k,3);block(x,y-.071,z+.041,.069,.066,.010,.013,'#ffe592',k,3);B(0,.058,.165,.037,'#705e41');B(0,-.139,.158,.035,'#705e41');
  L(-.039,.070,-.036,.127,.02);L(-.036,.127,.035,.127,.02);L(.035,.127,.039,.070,.02);break;
 case 'guard':{
  const v=[[0,-.131],[-.097,-.04],[-.102,.105],[.102,.105],[.097,-.04]].map(([u,v])=>[x+u,y+v,z+.032]);
  for(let i=0;i<v.length;i++)tri(v[(i+1)%v.length],v[i],[x,y,z+.059],'#b4bdad',k,2);
  break;}
 case 'star':{
  const v=Array.from({length:10},(_,i)=>{const t=Math.PI*.5+i*Math.PI/5,l=i%2?.065:.139;return [x+Math.cos(t)*l,y+Math.sin(t)*l,z+.016]});
  for(let i=0;i<v.length;i++)tri(v[i],v[(i+1)%v.length],[x,y,z+.067],'#eac969',k,2);
  break;}
 case 'leaf':
  rock(x+.012,y+.008,z,.22,.126,.045,'#a3b195',k,.60);L(-.075,-.081,.091,.065,.022,'#e1e5c6');break;
 }
}
function growFootprint(start,x,y,k){for(let i=start;i<data.length;i+=11){data[i]=x+(data[i]-x)*k;data[i+1]=y+(data[i+1]-y)*k;}}
// Frontal silhouettes independent of the interaction geometry.
// [scale, resting Y, shadow X/Y, shadow radii, shadow rotation]
const contactProfiles={
 copper:[1.051,.028,-.011,-.027,.163,.118,-.16],
 wood:[1.02,.023,-.004,-.034,.171,.092,.29],
 stone:[1.13,.025,-.005,-.034,.166,.107,-.14],
 fish:[1.09,.019,.002,-.027,.174,.079,.10],
 pick:[1.07,.010,.005,-.019,.159,.095,.71],
 relic:[.99,.020,-.005,-.021,.133,.115,-.10]
};
function itemModel(o,x,y,z,k){
 switch(o.shape){
 case 'copper':rock(x-.025,y+.043,z,.254,.258,.160,'#e08346',k,.28);rock(x-.113,y-.066,z,.150,.137,.091,'#dc915b',k,-.26);rock(x+.096,y-.039,z,.151,.157,.107,'#b66a3d',k,.62);break;
 case 'wood':
  for(let j=0;j<3;j++){
   const u=x+(j-1)*.025,v=y+(j-1)*.065,t=z+j*.022;
   block(u,v,t,.307,.075,.078,.018,j%2?'#d39b58':'#b98046',k,1,.29,'#edb575');
   block(u+.063,v+.035,t+.078,.113,.010,.003,.003,'#886037',k,1,.29);
  }break;
 case 'stone':
  rock(x-.039,y+.018,z,.251,.226,.128,'#94958d',k,.38);
  rock(x+.093,y-.055,z+.005,.143,.131,.083,'#777e73',k,.06);break;
 case 'fish':
  rock(x-.031,y+.004,z,.239,.152,.082,'#5bb5a5',k,.02);
  block(x+.089,y+.047,z+.024,.143,.071,.049,.014,'#59a799',k,0,.57);
  block(x+.105,y-.034,z+.023,.125,.068,.048,.014,'#428d86',k,0,-.57);
  block(x-.112,y+.025,z+.079,.025,.025,.020,.008,'#1d3c38',k);
  block(x-.114,y+.030,z+.098,.008,.007,.004,.002,'#d7ebce',k);break;
 case 'pick':
  line(x-.102,y-.125,x+.057,y+.072,z,.061,.048,'#986238',k,1);
  line(x-.095,y-.114,x+.044,y+.058,z+.045,.019,.007,'#d1a06c',k,1);
  for(const [u,v,U,V] of [[-.122,.068,-.052,.124],[-.052,.124,.057,.121],[.057,.121,.131,.055]]){
   line(x+u,y+v,x+U,y+V,z+.021,.054,.052,'#c98042',k,2);
   line(x+u,y+v+.011,x+U,y+V+.011,z+.070,.016,.005,'#f0be79',k,2);
  }break;
 case 'drill':
  block(x-.031,y+.047,z,.221,.133,.094,.034,'#b58743',k,1,0,'#e5ba74');
  block(x-.074,y-.064,z+.008,.076,.121,.082,.019,'#715a40',k,1,-.25);
  for(let j=0;j<4;j++)block(x+.062+j*.020,y+.042,z+.061,.037,.052-j*.006,.035,.009,'#a0aba4',k,2,.51);
  break;
 case 'hammer':
  line(x-.087,y-.123,x+.045,y+.063,z,.066,.067,'#a47443',k,1);
  block(x+.029,y+.091,z+.028,.230,.106,.082,.028,'#87958a',k,2,-.15,'#c4cbba');break;
 case 'other':
  rock(x-.014,y+.01,z,.235,.194,.11,o.tint,k,.18);rock(x+.08,y-.052,z,.104,.103,.07,o.tint,k,-.13);break;
 case 'relic':
  block(x,y,z,.258,.257,.069,.071,'#9b6032',k,2,.12,'#f1c178');
  block(x,y,z+.061,.227,.226,.022,.062,'#be8b42',k,2,.12,'#f4c96e');
  block(x,y,z+.08,.169,.169,.012,.044,'#765233',k,0,.12);
  icon('star',x,y,z+.090,k);
  break;
 }
}
function focusCorners(x,y,z,w,h) {
 for(const X of [-1,1])for(const Y of [-1,1]){
  const a=x+X*w/2,b=y+Y*h/2;
  for(const [dx,dy] of [[-X*.084,0],[0,-Y*.066]]){
   line(a,b,a+dx,b+dy,z,.027,.005,'#271f17');
   line(a,b,a+dx,b+dy,z+.007,.013,.005,'#fff1d8');
  }
 }
}
function build(now){
 data=[];const s=model.get(), isBag=s.page==='bag', nodes=s.items;
 let running=false;
 for(const o of nodes){let a=lifts.get(o.id)||0;const target=o.id===s.id&&!o.locked&&o.id!=='empty'?1:0;
  if(reduce.matches)a=target;else if(Math.abs(a-target)>.011){a+=(target-a)*.22;running=true;}else a=target;
  lifts.set(o.id,a);}
 const base=isBag?palette.wood:palette.stoneDark, edge=isBag?palette.edge:palette.stone, mt=isBag?1:2;
 block(0,-.075,-.235,1.99,1.80,.265,.16,base,0,mt,0,edge);
 block(0,-.071,.03,1.86,1.67,isBag?.016:.060,.124,isBag?palette.frame:'#5c6651',0,mt,0,edge);
 if(isBag){
  const outer=oct(0,-.071,1.842,1.654,.125,.046), ledge=oct(0,-.071,1.818,1.632,.115,.145);
  const rim=oct(0,-.071,1.783,1.596,.105,.178), lip=oct(0,-.071,1.695,1.502,.090,.178), foot=oct(0,-.071,1.657,1.469,.087,.049);
  sides(outer,ledge,'#855523',0,1);sides(ledge,rim,'#d89f5c',0,1);inside(rim,lip,'#bf8545',0,1);inside(lip,foot,'#634325',0,1);
 }
 if(isBag){
  block(0,.502,.072,1.660,.287,.055,.072,'#57341f',0,1,0,'#b47847');
  for(const o of filters){
   const [x,y]=pos[o.id],k=idNum(o.id),sel=filterCategory(o)===s.category;
   const hot=hover===o.id, raise=sel?.030:0;
   block(x,y,.108,.381,.277,.098+raise,.043,sel?'#486c54':hot?'#795339':'#6d462a',k,1,0,sel?palette.mint:hot?'#d7ac71':'#c08f56');
   block(x,y,.204+raise,.313,.194,.018,.031,sel?'#3c5745':hot?'#725239':'#67462e',k,1,0,sel?'#9bd2b0':'#99704b');
   for(const dy of [-1,1])block(x+dy*.137,y,.224+raise,.023,.023,.012,.008,sel?palette.mint:'#b18558',k,0);
   if(focus===o.id)focusCorners(x,y,.249+raise,.361,.237);
  }
  for(let i=0;i<6;i++){
   const o=nodes[i], [x,y]=gridPos(i), k=o?idNum(o.id):0, sel=o&&s.id===o.id;
   tray(x,y,.497,.427,.047,hover===o?.id&&!sel?'#b17b46':base,o?'#4b2c18':'#452b1b',k,sel);
   if(o&&focus===o.id)focusCorners(x,y,.213,.458,.396);
   if(!o){block(x,y,.060,.073,.014,.003,.005,'#926340');continue;}
   const lift=lifts.get(o.id)||0;
   const [scale,raise,sx,sy,sw,sh,turn]=contactProfiles[o.shape]||contactProfiles.stone;
   if(o.qty){
    shadeDrop(x+sx+lift*.031,y+sy-lift*.042,.0618,sw+lift*.022,sh+lift*.024,.95-lift*.22,turn);
    shadeDrop(x+sx-.007+lift*.024,y+sy-.013-lift*.035,.062,(o.shape==='copper'?.106:sw*.65)+lift*.009,(o.shape==='copper'?.075:sh*.636)+lift*.012,.68-lift*.32,turn);
   }
   const itemY=y+raise,start=data.length;
   itemModel(o,x,itemY,.064+lift*.214,k);
   growFootprint(start,x,itemY,scale*(1+lift*.12));}
 } else {
  const links=[['dig','light'],['dig','guard'],['light','leaf'],['dig','star'],['light','star']];
  for(const [a,b] of links){const [x,y]=pos[a],[X,Y]=pos[b],co=b==='guard'||b==='leaf'?'#424d41':'#b39155';const mid=(y+Y)/2;
   if(Math.abs(y-Y)<.1)line(x,y,X,Y,.09,.045,.015,co);
   else{line(x,y,x,mid,.09,.039,.014,co);line(x,mid,X,mid,.09,.043,.014,co);line(X,mid,X,Y,.09,.04,.015,co);}}
  for(const o of nodes){const [x,y]=pos[o.id],k=idNum(o.id),sel=s.id===o.id,hot=hover===o.id,lift=o.locked?0:(lifts.get(o.id)||0)*.17;
   const b=o.locked?'#69746b':o.id==='dig'?'#b48345':'#929472';
   shadeDrop(x+.043+lift*.40,y-.035-lift*.46,.108,.257+lift*.25,.235+lift*.27,.95-lift*.72,.26);
   block(x,y,.092,.414,.454,.037,.062,'#354433',k,2);
   const start=data.length;
   block(x,y,.129+lift,.431,.466,.122,.063,sel&&!o.locked?palette.mint:hot?'#9daa9c':b,k,sel&&!o.locked?3:2);
   block(x,y,.245+lift,.361,.396,.035,.054,b,k,2,.00,sel&&!o.locked?'#f5dfab':'#aca789');
   icon(o.id,x,y+.014,.281+lift,k);
   if(o.locked){const X=x+.123,Y=y-.13;block(X,Y,.284,.065,.053,.02,.011,'#393f39',k);line(X-.023,Y+.015,X-.023,Y+.064,.286,.012,.014,'#d2cc9f',k);line(X-.026,Y+.063,X+.025,Y+.063,.286,.012,.014,'#d2cc9f',k);line(X+.023,Y+.013,X+.023,Y+.064,.286,.012,.014,'#d2cc9f',k);}
   growFootprint(start,x,y,1+lift*.38);
   if(focus===o.id)focusCorners(x,y,.351+lift,.390*(1+lift*.38),.412*(1+lift*.38));
  }
 }
 block(0,-.730,.081,1.10,.173,.048,.060,isBag?'#67472e':'#434b3b',0,mt);
 if(!isBag){for(let j=0;j<5;j++)block(-.214+j*.108,-.763,.130,.094,.033,.021,.012,j<2?'#ceaa64':'#686f57',0,j<2?3:2);}
 for(const o of tabs){const [x,y]=pos[o.id],k=idNum(o.id),sel=o.id===s.page;
  const raise=sel?.047:0, hot=hover===o.id;
  const c=sel?(isBag?'#577951':'#5b7b71'):hot?'#68756e':'#596563', gleam=sel?palette.mint:hot?'#b2b8a1':'#8c9b91';
  block(x,y,.019,.637,.232,.109,.054,'#26312a',0);
  block(x,y,.082,.608,.203,.115+raise,.050,c,k,2,0,gleam);
  for(const sign of [-1,1])block(x+sign*.242,y,.197+raise,.042,.045,.021,.017,gleam,k,0);
  if(focus===o.id)focusCorners(x,y,.243+raise,.571,.184);}
 total=data.length/33;
 return {s,nodes,running};
}
const angle={a:1,b:0,c:1,s:0};
const markers=new Map();
function projection(x,y,z){const X=x*angle.c+z*angle.s,Z=z*angle.c-x*angle.s;return [.5+X/S*.5,.5-(y*angle.a+Z*angle.b-.055)/S*.5];}
function mtext(id,text,style,x,y,z){
 if(!markers.has(id)){const e=document.createElement('span');e.className='mark '+style;overlay.append(e);markers.set(id,e);}
 const e=markers.get(id);e.textContent=text;
 const [u,v]=projection(x,y,z);e.style.left=u*100+'%';e.style.top=v*100+'%';
}
function marks(s,nodes){
 const show=new Set();
 for(const o of tabs){const [x,y]=pos[o.id];mtext(o.id,o.name,'tab',x,y,.220);show.add(o.id);}
 if(s.page==='bag'){
  for(const o of filters){const [x,y]=pos[o.id];mtext(o.id,o.name,'category',x,y,.239);show.add(o.id);}
  for(let i=0;i<nodes.length;i++){const o=nodes[i],[x,y]=gridPos(i),k=o.id+'q';if(o.qty){mtext(k,'×'+o.qty,'qty',x+.138,y-.132,.165);show.add(k);}}
 }
 mtext('meter',s.page==='bag'?filters.find(o=>filterCategory(o)===s.category).name+' '+s.count+'종':'Lv. 2 · 40 / 100','tab',0,s.page==='bag'?-.727:-.695,.151);show.add('meter');
 for(const [id,e] of markers)if(!show.has(id)){e.remove();markers.delete(id);}
}
function resize(){
 const r=canvas.getBoundingClientRect(),d=Math.min(devicePixelRatio||1,2),w=Math.max(1,Math.floor(r.width*d)),h=Math.max(1,Math.floor(r.height*d));
 if(w===canvas.width&&h===canvas.height&&hits)return;
 canvas.width=w;canvas.height=h;gl.bindFramebuffer(gl.FRAMEBUFFER,fb);gl.bindTexture(gl.TEXTURE_2D,tex);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
 gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,tex,0);
 gl.bindRenderbuffer(gl.RENDERBUFFER,dep);gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT16,w,h);
 gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,dep);
 hits=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE?1:0;gl.bindFramebuffer(gl.FRAMEBUFFER,null);
}
function paint(f){
 gl.bindFramebuffer(gl.FRAMEBUFFER,f);gl.viewport(0,0,canvas.width,canvas.height);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
 if(f)gl.disable(gl.BLEND);else gl.enable(gl.BLEND);
 gl.uniform1f(uh,f?1:0);gl.uniform4f(ua,angle.a,angle.b,angle.c,angle.s);gl.drawArrays(gl.TRIANGLES,0,data.length/11);
}
function draw(t){frame=0;if(fault||!gl)return;resize();const {s,nodes,running}=build(t);
 gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(data),gl.DYNAMIC_DRAW);paint(null);marks(s,nodes);
 if(window.__ui3d)window.__ui3d.triangles=total;
 if(running)frame=requestAnimationFrame(draw);
}
function kick(){if(!fault&&gl&&!frame)frame=requestAnimationFrame(draw);}
function logicalTargets() {
 const r=canvas.getBoundingClientRect(), s=model.get();
 const controls=tabs.concat(s.page==='bag'?filters:[]);
 return controls.map(o=>{
  const isTab=tabs.includes(o),[u,v]=projection(...pos[o.id],0);
  const w=Math.max(44,r.width*(isTab?.608:.381)/(2*S));
  const h=Math.max(44,r.height*(isTab?.232:.277)/(2*S));
  const x=r.left+u*r.width,y=r.top+v*r.height;
  return {key:o.id,left:x-w/2,right:x+w/2,top:y-h/2,bottom:y+h/2};
 });
}
function keyAt(clientX,clientY,logical=false){
 if(fault||!hits||!data.length)return null;
 const r=canvas.getBoundingClientRect(),x=Math.floor((clientX-r.left)*canvas.width/r.width),y=canvas.height-1-Math.floor((clientY-r.top)*canvas.height/r.height);
 if(x<0||y<0||x>=canvas.width||y>=canvas.height)return null;
 if(logical){
  const hit=logicalTargets().find(q=>clientX>=q.left&&clientX<q.right&&clientY>=q.top&&clientY<q.bottom);
  if(hit)return hit.key;
 }
 paint(fb);const p=new Uint8Array(4);gl.readPixels(x,y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,p);gl.bindFramebuffer(gl.FRAMEBUFFER,null);return KEYS[p[0]-1]||null;
}
canvas.addEventListener('pointerdown',e=>{if(e.isPrimary&&e.button===0)pointer={id:e.pointerId,x:e.clientX,y:e.clientY};});
canvas.addEventListener('pointercancel',()=>{pointer=null;});
canvas.addEventListener('pointerup',e=>{if(pointer?.id!==e.pointerId)return;
 const p=pointer;pointer=null;if(Math.hypot(e.clientX-p.x,e.clientY-p.y)>12)return;
 const key=keyAt(e.clientX,e.clientY,e.pointerType!=='mouse');if(key)openOrSelect(key);
});
canvas.addEventListener('pointermove',e=>{if(e.pointerType!=='mouse')return;
 const key=keyAt(e.clientX,e.clientY);if(hover!==key){hover=key;canvas.style.cursor=key?'pointer':'default';kick();}
});
canvas.addEventListener('pointerleave',()=>{hover=null;pointer=null;kick();});
new ResizeObserver(kick).observe(canvas);reduce.addEventListener('change',kick);
window.__ui3d={state:model.get,keyAt,logicalTargets,cues:()=>({focus,hover}),triangles:0,point(key){const r=canvas.getBoundingClientRect(),xy=pos[key]||slotPos(key);if(!xy)return null;const [x,y]=xy,z=tabs.some(o=>o.id===key)?.22:model.get().page==='bag'?.115:.28;const [u,v]=projection(x,y,z);return [r.left+u*r.width,r.top+v*r.height]}};
announce();
})();
