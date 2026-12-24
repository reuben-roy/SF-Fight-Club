#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../.."
dest=apps/web/public/media/studio
if [[ "$#" == 0 ]]; then set -- kanly device archlang pryzmera draftmux gomodel; fi
for name in "$@"; do
  case "$name" in
    kanly|device|archlang|pryzmera|draftmux|gomodel) ;;
    *) echo "Unrecognized pitch $name" >&2; exit 1;;
  esac
  src=".tmp/studio/inserts/$name"
  for n in $(seq 1 96); do
    test -s "$(printf '%s/shot-%04d.png' "$src" "$n")" || { echo "Missing $name frame $n" >&2; exit 1; }
  done
  ffmpeg -nostdin -hide_banner -v error -xerror -y -framerate 24 -start_number 1 \
    -i "$src/shot-%04d.png" -frames:v 96 -an -c:v libx264 -crf 19 -preset medium -pix_fmt yuv420p \
    -vf scale=1024:576:flags=lanczos -movflags +faststart "$src/pitch.mp4"
  mv "$src/pitch.mp4" "$dest/pitch-$name.mp4"
  cwebp -quiet -resize 840 0 -q 90 "$src/shot-0072.png" -o "$dest/print-$name.webp"
done
