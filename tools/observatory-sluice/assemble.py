#!/usr/bin/env python3
"""Prepare the observatory sluice art overlay for a local review.

Run: python3 tools/observatory-sluice/assemble.py BASELINE PRIVATE_MODELS OUTPUT
BASELINE is the approved observatory-motion HTML. PRIVATE_MODELS contains the
two original GLBs (filenames below) from the private handoff. Other game assets
are supplied by the existing authorized preview, not written by this tool.
OUTPUT must be a new directory. This tool does not deploy or change game state.
"""
from pathlib import Path
import argparse
import hashlib

BASELINE = "cada35e6ad84ea37613edce6af26a242015c21f69372f3b2048858ee6c3165c4"
CANDIDATE = "4530f162b8c97b47cee1c7a4f4c5b5e3170a2b7664ad93e4aa55679f7fbd5cb1"
MODELS = {
    "handle": ("Sandstar-Sluice-Handle-B-Patina.glb",
               "b63e9e768140f5a4b960e1ce79b89db4297d2b0d226eafc4a9eb715be0fbf06e"),
    "base": ("Sandstar-Sluice-Sandstone-Base.glb",
             "0fec2c44ddce37d344a13bfe714159bf93765634ee07a92b713f565421fc6039"),
}

def digest(blob):
    return hashlib.sha256(blob).hexdigest()

def assemble(baseline, models, out):
    raw = baseline.read_bytes()
    if digest(raw) != BASELINE:
        raise ValueError("Expected approved observatory-motion baseline")
    html = raw.decode("utf-8")
    names, sidecars = {}, {}
    for slug, (filename, expected) in MODELS.items():
        blob = (models / filename).read_bytes()
        if digest(blob) != expected or blob[:4] != b"glTF":
            raise ValueError(f"Unexpected model: {filename}")
        dst = f"sluice-{slug}-{expected[:12]}.glb"
        sidecars[dst] = blob
        names[slug] = "/assets/ruins-v3/" + dst
    old="""  box('분수 패널',shade[0],.88,.74,.60,X,.37,3.58);box('분수 레버',brass,.14,.55,.16,X,1.0,3.58).rotation.z=.35;"""
    new="""  const fallbackBase=box('분수 패널',shade[0],.88,.74,.60,X,.37,3.58);
  const fallbackLever=box('분수 레버',brass,.14,.55,.16,X,1.0,3.58);
  fallbackLever.rotation.z=.35;"""
    target="""  const loader=new window.GLTFLoader();
  const wanted=specs.map"""
    load="""  const loader=new window.GLTFLoader();
  archRoot.dataset.sluiceArt='fallback';
  Promise.all([loader.loadAsync('BASE'),loader.loadAsync('HANDLE')]).then(([base,handle])=>{
   const pivot=handle.scene.getObjectByName('Lever_Pivot');
   if(!pivot)throw Error('sluice lever pivot missing');
   const assembly=new T.Group();assembly.position.set(X,0,3.58);assembly.name='observatory:sluice-assembly';
   function place(scene,name,y,w,h,d,uniform){
    const b=new T.Box3().setFromObject(scene,true),center=b.getCenter(new T.Vector3()),size=b.getSize(new T.Vector3());
    if(![size.x,size.y,size.z].every(n=>Number.isFinite(n)&&n>.001))throw Error('sluice art bounds');
    const origin=new T.Group();origin.position.set(-center.x,-b.min.y,-center.z);origin.add(scene);
    const fit=new T.Group();fit.name=name;fit.add(origin);fit.position.y=y;
    const scales=[w/size.x,h/size.y,d/size.z];
    if(uniform)fit.scale.setScalar(Math.min(...scales));else fit.scale.set(...scales);
    scene.traverse(o=>{if(o.isMesh){o.receiveShadow=true;o.castShadow=true;}});
    assembly.add(fit);
   }
   place(base.scene,'sluice:stone',0,.88,.74,.60,false);
   place(handle.scene,'sluice:handle',.74,.68,.72,.50,true);
   room.add(assembly);set.sluicePivot=pivot;
   fallbackBase.visible=false;fallbackLever.visible=false;archRoot.dataset.sluiceArt='textured';
  }).catch(()=>{archRoot.dataset.sluiceArt='fallback';});
  const wanted=specs.map""".replace('BASE',names['base']).replace('HANDLE',names['handle'])
    frame="""  const low=s.route==='lower', high=s.route==='upper';"""
    motion=frame+"""
  if(set.sluicePivot){
   const target=low?.24:high?-.24:0;
   set.sluicePivot.rotation.x=ruinsReducedMotion.matches?target:TEMP(set.sluicePivot.rotation.x,target,.19);
  }""".replace('TEMP','window.THREE.MathUtils.lerp')

    for before, after in [(old, new), (target, load), (frame, motion)]:
        if html.count(before) != 1:
            raise ValueError("Observatory patch anchor missing or ambiguous")
        html = html.replace(before, after)
    result = html.encode("utf-8")
    if digest(result) != CANDIDATE:
        raise ValueError("Candidate does not match the tested revision")
    out.mkdir(parents=True, exist_ok=False)
    folder = out / "assets" / "ruins-v3"
    folder.mkdir(parents=True)
    for name, blob in sidecars.items():
        (folder / name).write_bytes(blob)
    (out / "observatory.html").write_bytes(result)
    print(CANDIDATE, out / "observatory.html")

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("baseline", type=Path)
    parser.add_argument("private_models", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    assemble(args.baseline, args.private_models, args.output)
