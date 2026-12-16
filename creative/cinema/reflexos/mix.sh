#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
export PATH=/opt/homebrew/opt/ffmpeg-full/bin:$PATH
node som.mjs
ffmpeg -v error -i cache/filme.mp4 -f s16le -ar 48000 -ac 2 -i cache/som.s16 -map 0:v -map 1:a -c:v copy -c:a aac -b:a 256k -movflags +faststart -metadata title="Reflexos | Cine Aurora" -metadata artist="Cafeína Creative Lab" -y Reflexos.mp4
ffmpeg -v error -ss 1.5 -t 5.166667 -i cache/filme.mp4 -f s16le -ar 48000 -ac 2 -ss 1.5 -i cache/som.s16 -t 5.25 -map 0:v -map 1:a -c:v copy -af 'afade=t=in:d=0.10,afade=t=out:st=4.91:d=0.34' -c:a aac -b:a 256k -movflags +faststart -metadata title="Reflexos | A poça" -metadata artist="Cafeína Creative Lab" -y Poca.mp4
ffmpeg -v error -ss 4.25 -i Reflexos.mp4 -frames:v 1 -y fotograma.png
