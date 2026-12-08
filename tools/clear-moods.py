"""
Makes see-through copies of the DAISY mood faces (apps/web/src/brand/moods -> apps/web/src/brand/moods-clear).

The supplied files paint a pale frame, a white card and a soft shadow around each face. The demo owner asked on 8 Dec 2026
for the faces without that background. The originals stay untouched; this writes copies:
  loops/*.gif and transitions/*.gif -> animated WebP (lossless, same frame timings), stills/*.png -> PNG, and moods.json.

Per frame: every near-white pixel connected to the image edge is background and becomes transparent (that takes the frame,
the card and the shadow). Pixels on the boundary are un-blended from white, so edges stay smooth on dark rows.
Run from the repo root: python3 -I tools/clear-moods.py   (needs Pillow and numpy)
"""
import json
import os
import sys
from collections import deque
from multiprocessing import Pool

import numpy as np
from PIL import Image, ImageSequence

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "apps/web/src/brand/moods")
DST = os.path.join(ROOT, "apps/web/src/brand/moods-clear")
LIGHT = 228  # all channels at least this: background, when connected to the edge
EDGE_SPAN = 0.45  # a boundary pixel this far from white (0..1) is fully opaque


def clear_frame(frame: Image.Image) -> Image.Image:
    a = np.asarray(frame.convert("RGBA"), dtype=np.int32)
    h, w, _ = a.shape
    light = a[:, :, :3].min(axis=2) >= LIGHT
    bg = np.zeros((h, w), dtype=bool)
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            if light[y, x] and not bg[y, x]:
                bg[y, x] = True
                q.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if light[y, x] and not bg[y, x]:
                bg[y, x] = True
                q.append((y, x))
    while q:
        y, x = q.popleft()
        for ny, nx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
            if 0 <= ny < h and 0 <= nx < w and light[ny, nx] and not bg[ny, nx]:
                bg[ny, nx] = True
                q.append((ny, nx))
    near = np.zeros_like(bg)
    near[1:, :] |= bg[:-1, :]
    near[:-1, :] |= bg[1:, :]
    near[:, 1:] |= bg[:, :-1]
    near[:, :-1] |= bg[:, 1:]
    ring = near & ~bg
    out = a.copy()
    out[bg] = 0
    rgb = a[:, :, :3].astype(np.float64)
    k = (255 - rgb).max(axis=2) / 255.0
    alpha = np.clip(k / EDGE_SPAN, 0, 1)
    safe = np.where(alpha > 0, alpha, 1)[..., None]
    unblended = np.clip((rgb - 255 * (1 - alpha[..., None])) / safe, 0, 255)
    ring_alpha = np.where(alpha <= 0.02, 0, alpha)
    out[ring, :3] = unblended[ring].astype(np.int32)
    out[ring, 3] = (ring_alpha[ring] * 255).astype(np.int32)
    out[~bg & ~ring, 3] = 255
    return Image.fromarray(out.astype(np.uint8), "RGBA")


def convert(rel: str) -> tuple[str, str, int, int]:
    src = os.path.join(SRC, rel)
    im = Image.open(src)
    frames, durations = [], []
    for f in ImageSequence.Iterator(im):
        frames.append(clear_frame(f.copy()))
        durations.append(int(f.info.get("duration", im.info.get("duration", 100))))
    if rel.startswith("stills/"):
        out_rel = rel
        frames[0].save(os.path.join(DST, out_rel), optimize=True)
    else:
        out_rel = os.path.splitext(rel)[0] + ".webp"
        frames[0].save(os.path.join(DST, out_rel), save_all=True, append_images=frames[1:], duration=durations, loop=0, lossless=True, method=6)
    return rel, out_rel, len(frames), sum(durations)


def main() -> None:
    rels = [f"{d}/{n}" for d in ("loops", "transitions", "stills") for n in sorted(os.listdir(os.path.join(SRC, d)))]
    for d in ("loops", "transitions", "stills"):
        os.makedirs(os.path.join(DST, d), exist_ok=True)
    with Pool() as pool:
        done = pool.map(convert, rels)
    renamed = {rel: out for rel, out, _, _ in done}
    with open(os.path.join(SRC, "moods.json")) as f:
        manifest = json.load(f)
    manifest["source"] = "See-through copies of the DAISY Soft Square sentiment animations, made by tools/clear-moods.py from apps/web/src/brand/moods (originals unchanged). 200 x 135 px."

    def swap(node):
        if isinstance(node, dict):
            return {k: (renamed.get(v, v) if k == "file" else swap(v)) for k, v in node.items()}
        if isinstance(node, list):
            return [swap(v) for v in node]
        return node

    with open(os.path.join(DST, "moods.json"), "w") as f:
        json.dump(swap(manifest), f, indent=1)
        f.write("\n")
    total = sum(n for _, _, n, _ in done)
    print(f"{len(done)} files, {total} frames -> {DST}", file=sys.stderr)


if __name__ == "__main__":
    main()
