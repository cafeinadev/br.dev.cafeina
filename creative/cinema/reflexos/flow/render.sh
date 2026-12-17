set -eo pipefail
cd "$(dirname "$0")/.."
export PATH=/opt/homebrew/opt/ffmpeg-full/bin:$PATH
clang++ -std=c++17 -O3 -ffast-math -fblocks flow/hibrido.cpp -o cache/hibrido
ffmpeg -loglevel error -i flow/reflexos-veo.mp4 -filter_complex "[0:v]split=3[a][b][c];[a]trim=end_frame=1[d];[b]trim=start_frame=191,setpts=PTS-STARTPTS,crop=240:160:1040:0[e];[d][e]overlay=1040:0:shortest=1[g];[c]trim=end_frame=144[q];[g][q]concat=n=2:v=1:a=0" -fps_mode passthrough -pix_fmt rgb24 -f rawvideo - | cache/hibrido | ffmpeg -loglevel error -f rawvideo -pix_fmt rgb24 -s 1280x720 -r 24 -i - -f s16le -ar 48000 -ac 2 -ss 2.06 -i cache/som.s16 -t 6 -vf "crop=1280:536:0:72,scale=out_color_matrix=bt709,format=yuv420p" -colorspace bt709 -af 'afade=in:d=0.15,afade=out:st=5:d=1' -c:v libx264 -crf 15 -c:a aac -movflags faststart -y flow/hibrido.mp4
