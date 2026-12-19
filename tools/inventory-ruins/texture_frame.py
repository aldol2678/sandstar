"""Optional texture injection; consumes validated versioned inputs."""
def textured(app, coordinates, image):
    s = app
    s=s.replace("const palette=", """const oakMesh=@@COORDS@@; const oakImage='@@TEXTURE@@';let oakTex=null,oakReady=false;
const palette=""",1)
    s=s.replace('uniform float hit;', 'uniform float hit; uniform sampler2D oak;')
    s=s.replace(" if(material>3.6){",""" if(material>4.6){
  if(hit>.5) discard;
  vec2 q=abs(where.xy-vec2(0.,-.06));
  if(q.x<.858 && q.y<.734 && q.x+q.y<1.525) discard;
  vec3 wood=texture2D(oak,paint.rg).rgb;
  float keyLight=clamp(dot(normalize(normal),normalize(vec3(-.5,.65,1.))),0.,1.);
  gl_FragColor=vec4(mix(wood,vec3(dot(wood,vec3(.299,.587,.114))),.21)*(.56+.43*keyLight)*vec3(1.07,1.00,.91),1.);return;
 }
 if(material>3.6){""",1)
    s=s.replace("gl.disable(gl.DITHER);","""oakTex=gl.createTexture();gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,oakTex);
 gl.uniform1i(gl.getUniformLocation(pr,'oak'),1);gl.activeTexture(gl.TEXTURE0);
 const im=new Image();im.onload=()=>{
   gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,oakTex);
   gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);
   gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,im);
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
   gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);gl.activeTexture(gl.TEXTURE0);oakReady=true;kick();
 };im.src=oakImage;
 gl.disable(gl.DITHER);""",1)
    i=s.index("function build(now)")
    s=s[:i]+"""function actualOakFrame(){
  for(let i=0;i<oakMesh.length;i+=15){
   const a=oakMesh,b=i+5,c=i+10;
   const x=a[b]-a[i],y=a[b+1]-a[i+1],z=a[b+2]-a[i+2],u=a[c]-a[i],v=a[c+1]-a[i+1],w=a[c+2]-a[i+2];
   const N=[y*w-z*v,z*u-x*w,x*v-y*u],l=Math.hypot(...N);
   if(l<1e-7)continue;
   for(const j of [i,b,c])data.push(a[j],a[j+1],a[j+2],N[0]/l,N[1]/l,N[2]/l,a[j+3],a[j+4],0,0,5);
  }
}
"""+s[i:]
    anchor="if(isBag){\n  block(0,.502"
    assert s.count(anchor)==1
    s=s.replace(anchor,"if(isBag){\n  if(oakReady)actualOakFrame();\n  block(0,.502",1)
    s=s.replace("if(window.__ui3d)window.__ui3d.triangles=total;","if(window.__ui3d){window.__ui3d.triangles=total;window.__ui3d.oakReady=oakReady;window.__ui3d.oakDrawn=oakReady&&s.page==='bag';}",1)
    s=s.replace("const raise=sel?.047:0", "const liftTab=isBag&&oakReady?.118:0;const raise=sel?.047:0",1)
    s=s.replace("block(x,y,.019,.637","block(x,y,.019+liftTab,.637",1).replace("block(x,y,.082,.608","block(x,y,.082+liftTab,.608",1).replace("y,.197+raise,.042","y,.197+raise+liftTab,.042",1).replace("y,.243+raise,.571","y,.243+raise+liftTab,.571",1)
    return s.replace("@@COORDS@@", coordinates).replace("@@TEXTURE@@", image)
