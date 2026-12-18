#!/usr/bin/env bash
# Trim the demo recordings to the dig itself and put baseline and mesh side by side.
#   bash tools/mining-mesh/qa/compose.sh <demo dir> <out dir>
set -euo pipefail
in="$1"; out="$2"; mkdir -p "$out"
font=/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf
for scene in center corner boundary dpad; do
  [ -f "$in/$scene-before.webm" ] || continue
  read -r b0 b1 < <(node -e 'const j=require(process.argv[1]);console.log(Math.max(0,j.begin-400)/1000,(j.end+300)/1000)' "$(realpath "$in/$scene-before.json")")
  read -r a0 a1 < <(node -e 'const j=require(process.argv[1]);console.log(Math.max(0,j.begin-400)/1000,(j.end+300)/1000)' "$(realpath "$in/$scene-after.json")")
  if [ "$scene" = dpad ]; then crop="crop=390:844:0:0"; else crop="crop=720:500:280:134"; fi
  label() { echo "drawbox=x=0:y=0:w=iw:h=30:color=black@0.55:t=fill,drawtext=fontfile=$font:text='$1':x=10:y=7:fontsize=16:fontcolor=white"; }
  ffmpeg -v error -y -ss "$b0" -to "$b1" -i "$in/$scene-before.webm" -ss "$a0" -to "$a1" -i "$in/$scene-after.webm" -filter_complex \
    "[0:v]$crop,$(label 'BEFORE  tile blocks'),setpts=PTS-STARTPTS[l];[1:v]$crop,$(label 'AFTER  continuous mesh'),setpts=PTS-STARTPTS[r];[l][r]hstack=inputs=2,pad=ceil(iw/2)*2:ceil(ih/2)*2[v]" \
    -map "[v]" -r 25 -c:v libx264 -crf 24 -preset slow -pix_fmt yuv420p -movflags +faststart "$out/$scene-before-after.mp4"
  ffmpeg -v error -y -sseof -0.2 -i "$out/$scene-before-after.mp4" -frames:v 1 "$out/$scene-before-after-last.png"
  echo "$out/$scene-before-after.mp4"
done
