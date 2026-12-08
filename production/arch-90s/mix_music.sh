#!/usr/bin/env bash
# Usage: ./mix_music.sh music.(mp3|wav) [out.mp4]
# Remuxes the silent picture with narration + music (-12 dB, sidechain-ducked (ratio 3), 1.5 s fade-in, 3 s fade-out).
set -euo pipefail
OUT_DIR=/tmp/claude-0/s/415688884659/scratchpad/arch-video/out
MUSIC="$1"; DEST="${2:-$OUT_DIR/V05_architecture_90s_voice_music.mp4}"
ffmpeg -y -i "$OUT_DIR/V05_architecture_90s_silent.mp4" -i "$OUT_DIR/narration.wav" -i "$MUSIC" -filter_complex \
"[2:a]aloop=loop=-1:size=2e9,atrim=0:90,volume=-12dB,afade=t=in:st=0:d=1.5,afade=t=out:st=87:d=3[m];\
[1:a]asplit=2[n1][n2];\
[m][n1]sidechaincompress=threshold=0.02:ratio=3:attack=30:release=450[duck];\
[duck][n2]amix=inputs=2:normalize=0:duration=first,alimiter=limit=0.89:level=disabled,atrim=0:90[a]" \
-map 0:v -map "[a]" -c:v copy -c:a aac -b:a 192k -movflags +faststart -t 90 "$DEST"
