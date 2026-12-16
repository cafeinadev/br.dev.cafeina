#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
export PATH=/opt/homebrew/opt/ffmpeg-full/bin:$PATH
mkdir -p cache
for name in agua fechado aceso mao; do
  ffmpeg -v error -i plates/$name.png -pix_fmt rgba -f rawvideo -y cache/$name.rgba
done
clang++ -std=c++17 -ffast-math -O3 -mcpu=native -fblocks reflexos.cpp -o cache/render
cache/render 0 204 8 | ffmpeg -hide_banner -loglevel error -f rawvideo -pixel_format rgb24 -video_size 1920x804 -framerate 24 -i pipe:0 -an -vf 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p' -colorspace bt709 -color_trc bt709 -color_primaries bt709 -c:v libx264 -preset medium -crf 14 -force_key_frames 1.5,6.75 -movflags +faststart -y cache/filme.mp4
