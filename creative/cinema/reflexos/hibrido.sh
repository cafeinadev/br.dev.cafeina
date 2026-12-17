#!/bin/bash
set -euo pipefail
# Run in the directory containing cache/filme.mp4 and flow/hibrido.mp4.
mkdir -p filme fotogramas
ffmpeg -v error -i cache/filme.mp4 -i flow/hibrido.mp4 -f s16le -ar 48000 -ac 2 -i cache/som.s16 -filter_complex '
[0:v]split[a][b];
[a]trim=end_frame=36,setpts=PTS-STARTPTS[start];
[1:v]trim=end_frame=112,setpts=(N+14*min(N/44\,1))/(24*TB),fps=24,scale=1920:804,setsar=1[mid];
[b]trim=start_frame=162,setpts=PTS-STARTPTS[end];
[start][mid][end]concat=n=3:v=1:a=0[v]' -map '[v]' -map 2:a -c:v libx264 -crf 14 -colorspace bt709 -color_trc bt709 -color_primaries bt709 -c:a aac -b:a 256k -y filme/Reflexos.mp4
for pair in fechado:0.2 reflexo:2.4 luz:8.4; do
 ffmpeg -v error -ss "${pair#*:}" -i filme/Reflexos.mp4 -frames:v 1 -y "fotogramas/${pair%:*}.png"
done
