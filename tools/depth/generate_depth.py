"""Generate depth maps for the property photographs (offline, one-off asset step).

The website's 2.5D parallax uses a greyscale depth map beside each photograph
(white = near the camera, black = far). This script produces those maps with
Depth Anything V2 *Small* (Apache-2.0 licence, so it may be used for a commercial
site; the Base and Large checkpoints are non-commercial and must not be used).

Usage (Windows PowerShell or any shell):

    pip install onnxruntime numpy pillow
    python tools/depth/generate_depth.py

Model file (99 MB, not committed):
    tools/models/depth_anything_v2_vits.onnx
    https://github.com/fabio-sim/Depth-Anything-ONNX/releases/download/v2.0.0/depth_anything_v2_vits.onnx

Input : assets-src/photos/**/*.jpg
Output: assets-src/depth/<same-relative-path>.png  (8-bit greyscale, same size as the photo)

`npm run media:build` then turns each depth map into the web variants.
"""

from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import onnxruntime as ort
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "assets-src" / "photos"
OUT = ROOT / "assets-src" / "depth"
MODEL = ROOT / "tools" / "models" / "depth_anything_v2_vits.onnx"

# This ONNX export has a fixed 518 x 518 input. The photograph is squashed to
# that square and the result is stretched back to the photograph's own shape.
INPUT_SIDE = 518
MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)


def depth_for(session: ort.InferenceSession, image: Image.Image) -> Image.Image:
    rgb = image.convert("RGB")
    square = rgb.resize((INPUT_SIDE, INPUT_SIDE), Image.Resampling.BICUBIC)
    arr = np.asarray(square, dtype=np.float32) / 255.0
    arr = ((arr - MEAN) / STD).transpose(2, 0, 1)[None, ...].astype(np.float32)
    name = session.get_inputs()[0].name
    out = session.run(None, {name: arr})[0]
    depth = np.squeeze(out).astype(np.float32)  # relative inverse depth: larger = nearer

    # Robust normalisation: clip the extreme 0.5 % so one bright lamp or a strip
    # of sky does not flatten the rest of the range.
    lo, hi = np.percentile(depth, [0.5, 99.5])
    depth = np.clip((depth - lo) / max(hi - lo, 1e-6), 0.0, 1.0)

    img = Image.fromarray((depth * 255.0 + 0.5).astype(np.uint8), mode="L")
    img = img.resize(rgb.size, Image.Resampling.BICUBIC)
    # A light blur removes patch seams; parallax needs smooth gradients, and
    # hard depth edges are what cause visible tearing at the silhouette.
    return img.filter(ImageFilter.GaussianBlur(radius=max(1.5, rgb.size[0] / 600)))


def main() -> int:
    if not MODEL.exists():
        print(f"Model not found: {MODEL}\nSee the header of this file for the download URL.")
        return 1
    options = ort.SessionOptions()
    options.log_severity_level = 3
    session = ort.InferenceSession(str(MODEL), options, providers=["CPUExecutionProvider"])

    photos = sorted(SRC.rglob("*.jpg"))
    if not photos:
        print(f"No photographs under {SRC}")
        return 1
    for photo in photos:
        target = OUT / photo.relative_to(SRC).with_suffix(".png")
        target.parent.mkdir(parents=True, exist_ok=True)
        with Image.open(photo) as image:
            depth = depth_for(session, image)
        depth.save(target, optimize=True)
        print(f"{photo.relative_to(ROOT)} -> {target.relative_to(ROOT)}")
    print(f"{len(photos)} depth maps written to {OUT.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
