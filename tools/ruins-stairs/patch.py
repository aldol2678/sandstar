"""Apply the shared passage profile and camera-relative movement to the v44 game."""
import sys
from pathlib import Path


def patch(html):
    def replace(old, new):
        nonlocal html
        if html.count(old) != 1:
            raise ValueError(f"Expected exactly one ruins anchor: {old[:80]}")
        html = html.replace(old, new)

    start = html.index("const ruinsPassage={")
    end = html.index("let ruinsWalkCrossing=", start)
    replace(html[start:end], Path(__file__).with_name("passage.js").read_text() + "\n")
    replace("const corridor=1-ruinsSmoothstep(.72,1.55,Math.abs(offset));",
            "const corridor=1-ruinsSmoothstep(ruinsPassage.walkHalf,ruinsPassage.half+.52,Math.abs(offset));")
    replace("Math.abs(local.x)<1.55", "Math.abs(local.x)<ruinsPassage.half+.52")
    replace("edge>=(town?.72:ruinsPassage.half)&&edge<1.37",
            "edge>=(town?ruinsPassage.walkHalf:ruinsPassage.half)"
            "&&edge<ruinsPassage.half+ruinsPassage.railWidth+(town?ruinsPassage.playerRadius:0)")
    replace("Math.abs(after.x)>.72", "Math.abs(after.x)>ruinsPassage.walkHalf")
    replace("Math.max(-.70,Math.min(.70,position.x))", "position.x")
    replace("Math.abs(local.x)<=.74", "Math.abs(local.x)<=ruinsPassage.walkHalf")
    replace("const r=ruinsPassage,half=r.half+.22;", "const r=ruinsPassage,half=r.half+r.railWidth;")
    replace("const x=Math.max(-12.2,Math.min(12.2,raw.position.x));const z=Math.max(-17.8,Math.min(17.8,raw.position.z));",
            "const z=Math.max(-17.8,Math.min(17.8,raw.position.z));\n"
            "  const x=ruinsRestoreX(Math.max(-12.2,Math.min(12.2,raw.position.x)),z,false);")
    replace("&&Number.isFinite(raw.position.z)&&!t25Blocked(raw.position.x,raw.position.z))def.position={x:raw.position.x,z:raw.position.z};",
            "&&Number.isFinite(raw.position.z)){const z=raw.position.z,x=ruinsRestoreX(raw.position.x,z,true);"
            "if(!t25Blocked(x,z))def.position={x,z};}")
    start = html.index(" const input=ruinsWalkVector(),x=input.x,f=-input.y;")
    end = html.index("\n}",start)
    replace(html[start:end], """ const input=ruinsWalkVector();
 if(!input.x&&!input.y)return {x:0,z:0};
 // The cinematic look-ahead also changes the view basis at the foot of the stairs.
 const [rx,,rz]=archCameraSetup().right;
 return {x:input.x*rx-input.y*rz,z:input.x*rz+input.y*rx};""")

    # A held forward input can mean uphill in the orbit camera but downhill on the town side.
    # Stop at the landing in that case. Release or changing heading re-arms it immediately.
    replace("const ruinsWalkKeys=new Set()", "let ruinsTownArrivalInput=null;\nconst ruinsWalkKeys=new Set()")
    replace("return {x:x/length,y:y/length};\n}\nfunction ruinsWalkDepth", """const vector={x:x/length,y:y/length};
 if(ruinsTownArrivalInput){
  const magnitude=Math.hypot(vector.x,vector.y);
  const dot=vector.x*ruinsTownArrivalInput.x+vector.y*ruinsTownArrivalInput.y;
  if(magnitude>.05&&dot>.92*magnitude)return {x:0,y:0};
  ruinsTownArrivalInput=null;
 }
 return vector;
}
function ruinsWalkDepth""")
    replace("window.addEventListener('keyup',event=>ruinsWalkKeys.delete(event.key.toLowerCase()),true);",
            "window.addEventListener('keyup',event=>{ruinsWalkKeys.delete(event.key.toLowerCase());"
            "if(ruinsTownArrivalInput)ruinsWalkVector();},true);")
    replace("ruinsWalkPointer=null;ruinsWalkStick.x=ruinsWalkStick.y=0;",
            "ruinsWalkPointer=null;ruinsWalkStick.x=ruinsWalkStick.y=0;if(ruinsTownArrivalInput)ruinsWalkVector();")
    replace("ruinsWalkStick.x=x/length;ruinsWalkStick.y=y/length;",
            "ruinsWalkStick.x=x/length;ruinsWalkStick.y=y/length;if(ruinsTownArrivalInput)ruinsWalkVector();")
    replace("window.addEventListener('blur',()=>{\n ruinsWalkKeys.clear();",
            "window.addEventListener('blur',()=>{\n ruinsTownArrivalInput=null;ruinsWalkKeys.clear();")
    replace("if(document.hidden){ruinsWalkKeys.clear();", "if(document.hidden){ruinsTownArrivalInput=null;ruinsWalkKeys.clear();")
    replace("const localX=position.x;\n try{", "const localX=position.x;\n const exitingInput=ruinsWalkVector();\n try{")
    replace("  if(!ok){\n   ruinsWalkRetryAt=", """  if(ok&&!town&&exitingInput.y<-.05){
   const length=Math.hypot(exitingInput.x,exitingInput.y);
   ruinsTownArrivalInput={x:exitingInput.x/length,y:exitingInput.y/length};
   ruinsWalkVector();
  }
  if(!ok){
   ruinsWalkRetryAt=""")
    return html


if __name__ == "__main__":
    source, output = map(Path, sys.argv[1:3])
    output.write_text(patch(source.read_text(encoding="utf-8")), encoding="utf-8")
