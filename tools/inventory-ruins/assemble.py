"""Apply only the inventory and ruins overlays to a locally supplied HTML."""
import argparse
import base64
import hashlib
import json
from pathlib import Path
from texture_frame import textured as inject_frame
HERE = Path(__file__).resolve().parent

def read(name):
    return (HERE / name).read_text(encoding="utf-8")

def apply(s, before, after):
    if s.count(before) != 1:
        raise ValueError(f"Expected one patch anchor, got {s.count(before)}: {before[:90]!r}")
    return s.replace(before, after, 1)

def asset(folder, name, kind):
    data = (folder / name).read_bytes()
    if kind == "glb" and (len(data) < 20 or data[:4] != b"glTF" or int.from_bytes(data[8:12], "little") != len(data)):
        raise ValueError(f"Invalid GLB: {name}")
    want = json.loads(read("private-inputs.json"))[name]
    if hashlib.sha256(data).hexdigest() != want:
        raise ValueError(f"Unrecognized {name}: SHA-256 does not match the validated asset")
    return data

def build_board(folder, textured):
    app = read("app.js")
    if textured:
        coords = asset(folder, "oak-coordinates.json", "json").decode()
        texture = base64.b64encode(asset(folder, "oak-web-texture.jpg", "jpeg")).decode()
        app = inject_frame(app, coords, "data:image/jpeg;base64," + texture)
    app = "\n".join(line for line in app.split("\n") if "window.__ui3d" not in line)
    return read("shell.html").replace("@@CORE@@", read("core.js")).replace("@@APP@@", app)

def build_overlay(s, folder):
    # Dial contact animator authored against the project's vendored Three globals.
    a = read("dial-adapter.js")
    kin = read("dial-contact.js").split("\n", 1)[1].replace("export ", "")
    kin = kin.replace("makeContact(avatar){","makeContact(avatar,anchor={x:0,z:RING_Z,floor:0}){").replace("at.z+=RING_Z;","at.x+=anchor.x;at.z+=anchor.z;").replace("origin.set(at.x,1.2,at.z)","origin.set(at.x,anchor.floor+1.2,at.z)").replace("?.point.y??.39","?.point.y??(anchor.floor+.39)")
    a = apply(a, "/* DIAL_KINEMATICS */", kin)
    for marker, name in (("HERO_GLB", "hero.glb"), ("RING_GLB", "turntable.glb")):
        embedded = base64.b64encode(asset(folder, name, "glb")).decode()
        a = apply(a, f"/* {marker} */", json.dumps(embedded))
    def patch(old, new):
        nonlocal s
        s = apply(s, old, new)
    edit = e = patch
    patch('function archThreeRender(cam){',a+'\nfunction archThreeRender(cam){')
    patch(' if(archRenderer===\'three\')archThreeBuildScene();'," if(archRenderer==='three'){archThreeBuildScene();sandDial.load(archThree);}")
    patch(' st.spark.position.set(.75*Math.sin(t),3.95+.12*Math.sin(t*2),-12.5+.75*Math.cos(t));\n st.renderer.render(st.scene,st.camera);',' st.spark.position.set(.75*Math.sin(t),3.95+.12*Math.sin(t*2),-12.5+.75*Math.cos(t));\n const dialOverride=sandDial.prepare(st,target);\n st.renderer.render(st.scene,st.camera);dialOverride?.restore();')
    patch(" if(!archWorldActive||m25bBusy)return false;\n if(archWorldNearExit())", " if(!archWorldActive||m25bBusy||sandDial.busy())return false;\n if(sandDial.near())return sandDial.act();\n if(archWorldNearExit())")
    patch(" $('archWorldAction').textContent=label;$('archWorldAction').disabled=!archWorldNearExit()&&!archWorldNearExhibit();"," if(sandDial.near())label=sandDial.busy()?'회전 중…':'회전판 돌리기';\n $('archWorldAction').textContent=label;$('archWorldAction').disabled=sandDial.busy()||!sandDial.near()&&!archWorldNearExit()&&!archWorldNearExhibit();")
    patch(" if(m25bBusy){archWorldDraw();return;}\n const previous={...archPlayer};"," if(m25bBusy||sandDial.busy()){archWorldDraw();return;}\n const previous={...archPlayer};")
    patch("if(![[-.31,-.31],[.31,-.31],[-.31,.31],[.31,.31]].some(([a,b])=>archWorldBlocked(next.x+a,next.z+b)))", "if(![[-.31,-.31],[.31,-.31],[-.31,.31],[.31,.31]].some(([a,b])=>archWorldBlocked(next.x+a,next.z+b)||sandDial.blocked(next.x+a,next.z+b)))")
    patch("function archWorldDeactivate(){\n archWorldClearInput();","function archWorldDeactivate(){\n sandDial.clear();archWorldClearInput();")
    patch("e.preventDefault();archRenderer='cpu';if(archThree)archThree.ready=false;","e.preventDefault();sandDial.clear();archRenderer='cpu';if(archThree)archThree.ready=false;")
    edit('const sandDial=(()=>{',read('dungeon.js')+'\nconst sandDial=(()=>{')
    edit("if(archRenderer==='three'){archThreeBuildScene();sandDial.load(archThree);}","if(archRenderer==='three'){archThreeBuildScene();ruinsDungeon.load(archThree);sandDial.load(archThree);}")
    edit(' const dialOverride=sandDial.prepare(st,target);',' ruinsDungeon.apply(st,target);\n const dialOverride=sandDial.prepare(st,target);\n ruinsDungeon.flow(Number(archRoot.dataset.dialTurns)||0,performance.now(),ruinsReducedMotion.matches);')
    edit('||sandDial.blocked(next.x+a,next.z+b)))','||sandDial.blocked(next.x+a,next.z+b)||(archRenderer===\'three\'&&ruinsDungeon.blocked(next.x+a,next.z+b))))')
    edit(" for(let z=16;z>-13;z-=4){archBox(archStatic,0,.025,z,5,.07,1.1,'metal');}"," for(let z=16;z>-13;z-=4){\n  if(archRenderer==='three'&&(z===0||z===-4)){\n   for(const side of [-1,1])archBox(archStatic,side*1.38,.018,z,2.14,.048,.84,'metal');\n  }else archBox(archStatic,0,.025,z,5,.07,1.1,'metal');\n }")
    e('const ruinsDungeon=(()=>{',read('alcove.js')+'\nconst ruinsDungeon=(()=>{')
    e('const on=Math.round(turn)%4===3&&Math.abs(turn-Math.round(turn))<.0001;',"""const aligned=Math.round(turn)%4===3&&Math.abs(turn-Math.round(turn))<.0001;
  ruinsAlcove.frame(aligned,now,reduced);
  const on=ruinsAlcove.open();""")
    e('ruinsDungeon.load(archThree);sandDial.load(archThree);','ruinsDungeon.load(archThree);ruinsAlcove.load(archThree);sandDial.load(archThree);')
    e(" if(Number.isFinite(raw.cameraYaw))d.cameraYaw=", """ d.starVeinFragment=raw.starVeinFragment===true;
 d.starVeinOpened=d.starVeinFragment||raw.starVeinOpened===true;
 if(Number.isFinite(raw.cameraYaw))d.cameraYaw=""")
    e(" sandDial.clear();archWorldClearInput();archWorldActive=false;"," sandDial.clear();ruinsAlcove.reset();archWorldClearInput();archWorldActive=false;")
    e(' if(sandDial.near())return sandDial.act();',' if(ruinsAlcove.near())return ruinsAlcove.act();\n if(sandDial.near()&&!ruinsAlcove.open())return sandDial.act();')
    e(" if(sandDial.near())label=sandDial.busy()?'회전 중…':'회전판 돌리기';\n $('archWorldAction').textContent=label;$('archWorldAction').disabled=sandDial.busy()||!sandDial.near()&&!archWorldNearExit()&&!archWorldNearExhibit();", """ ruinsAlcove.syncHud();
 if(sandDial.near()&&!ruinsAlcove.open())label=sandDial.busy()?'회전 중…':'회전판 돌리기';
 if(ruinsAlcove.near())label=ruinsAlcove.label();
 $('archWorldAction').textContent=label;$('archWorldAction').disabled=sandDial.busy()||!ruinsAlcove.near()&&!(sandDial.near()&&!ruinsAlcove.open())&&!archWorldNearExit()&&!archWorldNearExhibit();""")
    e("archRenderer==='three'&&ruinsDungeon.blocked(next.x+a,next.z+b)","archRenderer==='three'&&(ruinsDungeon.blocked(next.x+a,next.z+b)||ruinsAlcove.blocked(next.x+a,next.z+b))")
    e(" let set=null, state=null, revolutions=0, last=0;"," let set=null, state=null, revolutions=0, last=0;\n const reset=()=>{clear();revolutions=ruinsAlcove.open()?3:0;};")
    e('function archWorldActivate(){','function archWorldActivate(){\n ruinsAlcove.reset();sandDial.reset();')
    e('return {load,ready,near,blocked,act,prepare,clear,busy:()=>!!state,location};','return {load,ready,near,blocked,act,prepare,clear,reset,busy:()=>!!state,location};')
    markup="""<div class="arch-fragment">
  <button type="button" id="archFragmentJournal" aria-expanded="false" aria-controls="archFragmentNote" hidden>탐험 기록 · 옛 물길</button>
  <section id="archFragmentNote" role="region" aria-labelledby="archFragmentTitle" hidden>
   <div class="fragment-eyebrow">별맥 유적 · 탐험 기록</div>
   <strong id="archFragmentTitle">별샘으로 향하는 물길 조각</strong>
   <p>희미한 선 하나가 이 석실에서 별샘 쪽으로 이어진다. 나머지는 찢겨 있다.</p>
   <button id="archFragmentClose" type="button">기록 닫기</button>
  </section>
 </div>"""
    e('  <div id="archWorldToast"',markup+'\n  <div id="archWorldToast"')
    css="""<style>
.arch-fragment{position:absolute;top:calc(86px + env(safe-area-inset-top,0px));left:max(12px,env(safe-area-inset-left,0px));width:min(330px,calc(100% - 24px));z-index:3;pointer-events:none}
.arch-fragment button{min-height:44px;pointer-events:auto;border:1px solid #a79673;border-radius:8px;background:#273735;color:#f9eed5;padding:6px 12px;font:inherit;font-size:13px;cursor:pointer}
.arch-fragment #archFragmentNote{pointer-events:auto;margin-top:6px;padding:16px;border:1px solid #a5926b;border-radius:10px;background:#202e2bf5;color:#f8efd6;box-shadow:0 12px 32px #0009;line-height:1.52;word-break:keep-all}
.arch-fragment [hidden]{display:none!important}.arch-fragment .fragment-eyebrow{color:#c8b990;font-size:11px;letter-spacing:.09em;margin-bottom:5px}
.arch-fragment p{font-size:13px;margin:7px 0 10px}.arch-fragment strong{font-size:17px}
</style>"""
    e('</head>',css+'\n</head>')

    patch("function inventoryMenu(){ssOpenItems('inventory');}\nfunction bagMenu(){ssOpenItems('bag');}", read("inventory-adapter.js"))
    patch("SAVE_KEY=LEGACY_SAVE_KEY+':official-m25d'", "SAVE_KEY=LEGACY_SAVE_KEY+':inventory-ruins-review-v1'")
    patch('navigator.serviceWorker.register("/sw.js")','Promise.resolve({scope:"preview; service worker disabled"})')
    return s

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input_html", type=Path)
    parser.add_argument("asset_dir", type=Path)
    parser.add_argument("output_dir", type=Path)
    parser.add_argument("--textured-frame", action="store_true")
    a = parser.parse_args()
    if a.input_html.resolve() in { (a.output_dir / name).resolve() for name in ("index.html", "inventory-board.html") }:
        parser.error("Output cannot overwrite the input HTML")
    overlay = build_overlay(a.input_html.read_text(encoding="utf-8"), a.asset_dir)
    board = build_board(a.asset_dir, a.textured_frame)
    a.output_dir.mkdir(parents=True, exist_ok=True)
    (a.output_dir / "index.html").write_text(overlay, encoding="utf-8")
    (a.output_dir / "inventory-board.html").write_text(board, encoding="utf-8")

if __name__ == "__main__":
    main()
