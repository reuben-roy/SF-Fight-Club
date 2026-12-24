#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../.."
FRAMES="${1:-.tmp/studio/frames}"
DEST="${2:-apps/web/public/media/studio}"
mkdir -p "$DEST"
for number in $(seq 1 288); do
  frame="$(printf '%s/shot-%04d.png' "$FRAMES" "$number")"
  if [[ ! -s "$frame" ]]; then echo "Missing $frame" >&2; exit 1; fi
done
source_args=(-hide_banner -v error -y -framerate 24 -start_number 1 -i "$FRAMES/shot-%04d.png" -i packages/video/blender/opening.flac -t 12 -pix_fmt yuv420p)
ffmpeg "${source_args[@]}" -c:v libx264 -preset medium -crf 16 -c:a aac -b:a 192k -movflags +faststart "$DEST/opening.mp4"
ffmpeg "${source_args[@]}" -vf scale=1280:720:flags=lanczos -c:v libvpx-vp9 -row-mt 1 -cpu-used 4 -b:v 0 -crf 23 -c:a libopus -b:a 128k "$DEST/opening.webm"
