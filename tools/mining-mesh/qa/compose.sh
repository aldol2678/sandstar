#!/usr/bin/env bash
# Trim the demo recordings to the dig itself and put baseline and mesh side by side; also make
# still comparison sheets at one scale: tile build | mesh | mesh with isolines.
#   bash tools/mining-mesh/qa/compose.sh <demo dir> <out dir>
set -euo pipefail
in="$1"; out="$2"; mkdir -p "$out"
font=/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf
label() { echo "drawbox=x=0:y=0:w=iw:h=30:color=black@0.55:t=fill,drawtext=fontfile=$font:text='$1':x=10:y=7:fontsize=16:fontcolor=white"; }
sheet() { # <crop> <moment> <scene> <out name>
  local crop="$1" moment="$2" scene="$3" name="$4"
  [ -f "$in/$scene-after-$moment-isolines.png" ] || return 0
  ffmpeg -v error -y -i "$in/$scene-before-$moment.png" -i "$in/$scene-after-$moment.png" -i "$in/$scene-after-$moment-isolines.png" -filter_complex \
    "[0:v]$crop,$(label 'TILE BUILD')[a];[1:v]$crop,$(label 'MESH')[b];[2:v]$crop,$(label 'MESH + ISOLINES')[c];[a][b][c]hstack=inputs=3[v]" \
    -map "[v]" -frames:v 1 "$out/$name.png"
  echo "$out/$name.png"
}
first=1
for scene in center corner boundary drag dpad; do
  [ -f "$in/$scene-before.webm" ] || continue
  read -r b0 b1 < <(node -e 'const j=require(process.argv[1]);console.log(Math.max(0,j.begin-400)/1000,(j.end+300)/1000)' "$(realpath "$in/$scene-before.json")")
  read -r a0 a1 < <(node -e 'const j=require(process.argv[1]);console.log(Math.max(0,j.begin-400)/1000,(j.end+300)/1000)' "$(realpath "$in/$scene-after.json")")
  if [ "$scene" = dpad ]; then crop="crop=390:844:0:0"; still="crop=390:620:0:150"; else crop="crop=720:500:280:134"; still="crop=420:330:430:236"; fi
  ffmpeg -v error -y -ss "$b0" -to "$b1" -i "$in/$scene-before.webm" -ss "$a0" -to "$a1" -i "$in/$scene-after.webm" -filter_complex \
    "[0:v]$crop,$(label 'BEFORE  tile blocks'),setpts=PTS-STARTPTS[l];[1:v]$crop,$(label 'AFTER  continuous mesh'),setpts=PTS-STARTPTS[r];[l][r]hstack=inputs=2,pad=ceil(iw/2)*2:ceil(ih/2)*2[v]" \
    -map "[v]" -r 25 -c:v libx264 -crf 26 -preset slow -pix_fmt yuv420p -movflags +faststart "$out/$scene-before-after.mp4"
  echo "$out/$scene-before-after.mp4"
  if [ "$first" = 1 ] && [ "$scene" != dpad ]; then sheet "crop=720:500:280:134" start "$scene" "00-first-screen-pc"; first=0; fi
  [ "$scene" = dpad ] && sheet "$still" start "$scene" "00-first-screen-phone"
  sheet "$still" end "$scene" "$scene-same-scale"
done
