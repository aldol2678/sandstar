"""Give the mine a continuous density-field terrain on a generated, tools-enabled game HTML.

Opt-in research build (tools/farm-cooking-b/build.sh --mesh). Tile ids, rewards, the save key and
game.edits are unchanged; the dug surface is saved in the separate field game.meshMineV1.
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
    replace('function updatePhysics(dt){\n', 'function updatePhysics(dt){if(meshOn()){meshRopeSettle();meshUnstick();}\n')
    # rope anchors: the tile rule stays as it is, the mesh build adds a short sidestep search around it
    replace('function findRopeAnchor(ignoreActive=false){if(paused', 'function meshBaseRopeAnchor(ignoreActive=false){if(paused')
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

    # drawing
    replace('function drawHighlight(){\n', 'function drawHighlight(){if(meshOn()){meshDrawAim();return;}\n')
    replace(" for(let y=fromY;y<=toY;y++)for(let x=fromX;x<=toX;x++){let t=tile(x,y);if(!t)continue;let sx=Math.round(x*T-camera.x),sy=Math.round(y*T-camera.y);ctx.drawImage(sprite(t,(x*3+y*7)&3),sx,sy,T+1,T+1);",
            " const meshDraw=meshOn();if(meshDraw)meshDrawWorld();\n"
            " for(let y=fromY;y<=toY;y++)for(let x=fromX;x<=toX;x++){let t=tile(x,y);if(!t)continue;if(meshDraw&&meshCarvable(x,y,t))continue;let sx=Math.round(x*T-camera.x),sy=Math.round(y*T-camera.y);ctx.drawImage(sprite(t,(x*3+y*7)&3),sx,sy,T+1,T+1);")

    # save adapter: one extra field next to the untouched tile save
    replace('function prepareVisionForSave(){\n', 'function prepareVisionForSave(){meshPrepareSave();\n')
    replace("throw Error('bad save');d.shelter=",
            "throw Error('bad save');d.meshMineV1=meshNormalizeSave(d.meshMineV1);if(!d.meshMineV1)delete d.meshMineV1;meshSeedBound=null;d.shelter=")
    return html


if __name__ == '__main__':
    source, output = map(Path, sys.argv[1:])
    output.write_text(patch(source.read_text(encoding='utf-8')), encoding='utf-8')
