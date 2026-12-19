"""Give the mine a continuous density-field terrain on a generated, tools-enabled game HTML.

Opt-in research build (tools/farm-cooking-b/build.sh --mesh). Tile ids and game.edits are unchanged;
the dug surface is saved in the separate field game.meshMineV1; materials are paid one item a
collected tile through the ledger in game.meshLedgerV1, which also records the removed volume. The build saves under its own lab key and reads the
official save only as a copy, so the official save is never written.
"""
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
MARK = 'mining-mesh-20261218'


def patch(html):
    if MARK in html:
        raise ValueError('mining mesh is already applied')

    def replace(old, new):
        nonlocal html
        if html.count(old) != 1:
            raise ValueError(f"Expected one game anchor near {old[:75]!r}, found {html.count(old)}")
        html = html.replace(old, new)

    def asset(name):
        return (HERE / name).read_text(encoding='utf-8')

    core = 'const SSMeshCore=(()=>{const module={exports:{}};\n' + asset('core.js') + '\nreturn module.exports;})();\n'
    ores = "const ORES=new Set(['copper','iron','crystal','titanium','starshard','orecoal','amber','opal']);\n"
    replace(ores, ores + core + asset('runtime.js') + '\n')

    # collision and movement follow the density field inside the mine
    replace('function collides(x,y){let l=', 'function collides(x,y){if(meshOn())return meshCollides(x,y);let l=')
    replace('function moveStep(dx,dy){if(dx){', 'function moveStep(dx,dy){if(meshOn()){meshMoveStep(dx,dy);return;}if(dx){')
    replace('function updatePhysics(dt){\n', 'function updatePhysics(dt){if(meshOn())meshUnstick();\n')
    # rope: body path, cable and contact are judged on the mesh surface
    replace('function findRopeAnchor(ignoreActive=false){if(paused',
            'function findRopeAnchor(ignoreActive=false){if(meshOn())return meshFindRopeAnchor(ignoreActive);if(paused')
    replace("  let clear=true;\n  for(let y=p.y;y>=exitY;y-=.10){if(collides(p.x,y)){clear=false;break;}}\n"
            "  if(!clear||collides(p.x,exitY))continue;\n"
            "  const n=Math.ceil(Math.abs(landingX-p.x)/.1);\n"
            "  for(let i=1;i<=n;i++)if(collides(p.x+(landingX-p.x)*i/n,exitY)){clear=false;break;}\n",
            "  let clear=true,pathX=p.x;\n"
            "  if(meshOn()){const path=meshRopePath(p.x,p.y,exitY);clear=path.ok;pathX=path.x;}\n"
            "  else{for(let y=p.y;y>=exitY;y-=.10){if(collides(p.x,y)){clear=false;break;}}}\n"
            "  if(!clear||collides(pathX,exitY))continue;\n"
            "  const n=Math.ceil(Math.abs(landingX-pathX)/.1);\n"
            "  for(let i=1;i<=n;i++)if(collides(pathX+(landingX-pathX)*i/n,exitY)){clear=false;break;}\n")
    replace("else if(!solid(tile(rope.anchor.x,rope.anchor.y))){releaseRope();",
            "else if(meshOn()?!meshRopeHolds(rope.anchor):!solid(tile(rope.anchor.x,rope.anchor.y))){releaseRope();")
    replace(' if(solid(tile(Math.floor(tx),Math.floor(ty))))return false;',
            ' if(meshOn()?meshSolidPoint(tx,ty):solid(tile(Math.floor(tx),Math.floor(ty))))return false;')

    # every tile change keeps the surrounding surface where it is
    replace(" const k=key(x,y),b=terrainType(x,y);\n if(t===b)delete game.edits[k];else game.edits[k]=t;\n onVisibleTileChanged(x,y,t);",
            " const k=key(x,y),b=terrainType(x,y),meshOld=tile(x,y);meshBeforeTile(x,y);\n"
            " if(t===b)delete game.edits[k];else game.edits[k]=t;\n meshAfterTile(x,y,t,meshOld);onVisibleTileChanged(x,y,t);")

    # digging: aim point and tool path instead of a whole tile
    replace('function mineHold(dt){\n', 'function mineHold(dt){if(meshOn()){meshMineHold(dt);return;}\n')
    replace('function miningTarget(){if(ssRegion===TOWN_WORLD_ID)return null;',
            'function miningTarget(){if(ssRegion===TOWN_WORLD_ID)return null;if(meshOn())return meshAimTile();')
    replace("ssMineNotice('마을 바닥은 보호되어 채굴할 수 없어요');return;}let t=tile(x,y);",
            "ssMineNotice('마을 바닥은 보호되어 채굴할 수 없어요');return;}let t=tile(x,y);"
            "if(!force&&t!=='chest'&&t!=='bed'&&meshOn()){meshTap();return;}")

    # rewards: inside the mine, materials are paid through the ledger (one item a collected tile)
    replace("  game.inv[orig]=(game.inv[orig]||0)+1;\n  popText(x,y,'+1 '+(MATERIAL_NAMES[orig]||orig),ORES.has(t)?'#f3de94':'#d7f7dd');\n",
            "  if(meshOn())meshLedgerTile(x,y,orig);else{game.inv[orig]=(game.inv[orig]||0)+1;\n"
            "  popText(x,y,'+1 '+(MATERIAL_NAMES[orig]||orig),ORES.has(t)?'#f3de94':'#d7f7dd');}\n")
    replace("   game.inv[orig]++;game.pickaxeForge.bonusOreDrops=",
            "   if(meshOn())meshLedgerBonus(x,y,orig);else game.inv[orig]++;game.pickaxeForge.bonusOreDrops=")
    replace(" if(SS_CARGO_WEIGHTS[orig])ssCargoCollect(orig,Math.max(0,(game.inv[orig]||0)-cargoBefore));",
            " if(SS_CARGO_WEIGHTS[orig]&&!meshOn())ssCargoCollect(orig,Math.max(0,(game.inv[orig]||0)-cargoBefore));")

    # drawing
    replace('function drawHighlight(){\n', 'function drawHighlight(){if(meshOn()){meshDrawAim();return;}\n')
    replace(" for(let y=fromY;y<=toY;y++)for(let x=fromX;x<=toX;x++){let t=tile(x,y);if(!t)continue;let sx=Math.round(x*T-camera.x),sy=Math.round(y*T-camera.y);ctx.drawImage(sprite(t,(x*3+y*7)&3),sx,sy,T+1,T+1);",
            " const meshDraw=meshOn();if(meshDraw)meshDrawWorld();\n"
            " for(let y=fromY;y<=toY;y++)for(let x=fromX;x<=toX;x++){let t=tile(x,y);if(!t)continue;if(meshDraw&&meshCarvable(x,y,t))continue;let sx=Math.round(x*T-camera.x),sy=Math.round(y*T-camera.y);ctx.drawImage(sprite(t,(x*3+y*7)&3),sx,sy,T+1,T+1);")

    # save: the lab build writes under its own key and reads the official save only as a copy
    replace(", SAVE_KEY=LEGACY_SAVE_KEY+':official-m25d';",
            ", PREVIOUS_OFFICIAL_SAVE_KEY=LEGACY_SAVE_KEY+':official-m25d', SAVE_KEY=LEGACY_SAVE_KEY+':mesh-lab-v1';")
    replace("  raw=localStorage.getItem(SAVE_KEY);\n",
            "  raw=localStorage.getItem(SAVE_KEY);\n  if(raw===null)raw=localStorage.getItem(PREVIOUS_OFFICIAL_SAVE_KEY); // read-only copy\n")
    # one extra field next to the tile save; tiles and surface are written together or not at all
    replace('function prepareVisionForSave(){\n', 'function prepareVisionForSave(){meshPrepareSave();\n')
    replace("localStorage.setItem(SAVE_KEY,JSON.stringify(game));saveOkay=true;if(!silent)flash('월드 저장 완료');return true}catch(e){saveOkay=false;",
            "localStorage.setItem(SAVE_KEY,JSON.stringify(game));saveOkay=true;meshSaveResult(true);if(!silent)flash('월드 저장 완료');return true}catch(e){saveOkay=false;meshSaveResult(false,e);")
    # fog: same sight rule and explored set, drawn without the tile grid
    replace(" const fade=visionFade();if(fade<=0)return;\n updateVisionCache();\n const fromX=Math.floor(camera.x/T),toX=Math.ceil((camera.x+viewW)/T),fromY=Math.floor(camera.y/T),toY=Math.ceil((camera.y+viewH)/T);\n ctx.save();ctx.globalAlpha=fade;\n",
            " const fade=visionFade();if(fade<=0)return;\n updateVisionCache();\n if(meshOn()){meshDrawFog(fade);return;}\n const fromX=Math.floor(camera.x/T),toX=Math.ceil((camera.x+viewW)/T),fromY=Math.floor(camera.y/T),toY=Math.ceil((camera.y+viewH)/T);\n ctx.save();ctx.globalAlpha=fade;\n")
    replace("throw Error('bad save');d.shelter=",
            "throw Error('bad save');d.meshMineV1=meshNormalizeSave(d.meshMineV1);if(!d.meshMineV1)delete d.meshMineV1;"
            "d.meshLedgerV1=meshNormalizeLedger(d.meshLedgerV1);if(!d.meshLedgerV1)delete d.meshLedgerV1;meshSeedBound=null;d.shelter=")
    return html


if __name__ == '__main__':
    source, output = map(Path, sys.argv[1:])
    output.write_text(patch(source.read_text(encoding='utf-8')), encoding='utf-8')
