#!/usr/bin/env python3
"""cutout.py — cut a character out of a photo with u2netp (onnxruntime) and normalise it.

Usage:
    python3 scripts/cutout.py photo.jpg out.png [--crop x0,y0,x1,y1]

--crop is in fractions of the frame (0..1); crop the person first — a full street photo
brings slivers of cars/background into the mask.

Dependencies (system python, not the Hermes venv which has no pip):
    export HTTPS_PROXY=http://127.0.0.1:8118 HTTP_PROXY=http://127.0.0.1:8118
    /usr/bin/python3 -m pip install --target ./libs onnxruntime
    curl -sL -o ./u2netp.onnx \
      https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx
Put libs/ and the model next to this script. Output: transparent PNG, crop to alpha bbox,
height 512 (aspect kept), centred on a 512px-high canvas.
"""
import sys, os
_HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.environ.get("CUTOUT_LIBS") or os.path.join(_HERE, "libs"))
import numpy as np
from PIL import Image, ImageFilter
from collections import deque
import onnxruntime as ort

HERE = os.path.dirname(os.path.abspath(__file__))
LIBS = os.environ.get("CUTOUT_LIBS") or os.path.join(HERE, "libs")
MODEL = os.environ.get("CUTOUT_MODEL") or os.path.join(HERE, "u2netp.onnx")


def run_mask(img: Image.Image) -> np.ndarray:
    sess = ort.InferenceSession(MODEL, providers=["CPUExecutionProvider"])
    inp = sess.get_inputs()[0].name
    w0, h0 = img.size
    small = img.resize((320, 320), Image.BILINEAR)
    arr = np.asarray(small.convert("RGB"), dtype=np.float32) / 255.0
    arr = (arr - np.array([0.485, 0.456, 0.406], dtype=np.float32)) / np.array([0.229, 0.224, 0.225], dtype=np.float32)
    arr = arr.transpose(2, 0, 1)[None, ...].astype(np.float32)
    out = sess.run(None, {inp: arr})[0][0][0]
    out = (out - out.min()) / (out.max() - out.min() + 1e-8)
    m = Image.fromarray((out * 255).astype(np.uint8)).resize((w0, h0), Image.BILINEAR)
    return np.asarray(m, dtype=np.float32) / 255.0


def drop_small_islands(rgba: Image.Image, min_px: int = 500) -> Image.Image:
    """Zero alpha of 4-connected components smaller than min_px (background whiskers)."""
    arr = np.asarray(rgba).copy()
    a = arr[:, :, 3]
    H, W = a.shape
    seen = np.zeros((H, W), bool)
    for y0 in range(H):
        for x0 in range(W):
            if a[y0, x0] <= 40 or seen[y0, x0]:
                continue
            q = deque([(y0, x0)]); seen[y0, x0] = True
            pts = []
            while q:
                cy, cx = q.popleft(); pts.append((cy, cx))
                for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    ny, nx = cy + dy, cx + dx
                    if 0 <= ny < H and 0 <= nx < W and a[ny, nx] > 40 and not seen[ny, nx]:
                        seen[ny, nx] = True; q.append((ny, nx))
            if len(pts) < min_px:
                for cy, cx in pts:
                    arr[cy, cx, 3] = 0
    return Image.fromarray(arr)


def main():
    src, dst = sys.argv[1], sys.argv[2]
    img = Image.open(src).convert("RGB")
    if "--crop" in sys.argv:
        x0, y0, x1, y1 = [float(v) for v in sys.argv[sys.argv.index("--crop") + 1].split(",")]
        w, h = img.size
        img = img.crop((int(x0 * w), int(y0 * h), int(x1 * w), int(y1 * h)))

    mask = np.clip((run_mask(img) - 0.25) / 0.55, 0, 1)
    alpha = Image.fromarray((mask * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2))
    rgba = img.convert("RGBA")
    rgba.putalpha(alpha)
    rgba = drop_small_islands(rgba)

    bbox = rgba.split()[3].point(lambda v: 255 if v > 40 else 0).getbbox()
    if bbox:
        rgba = rgba.crop(bbox)

    w, h = rgba.size
    scale = 512.0 / h
    rgba = rgba.resize((max(1, int(w * scale)), 512), Image.LANCZOS)
    canvas = Image.new("RGBA", (max(512, rgba.size[0]), 512), (0, 0, 0, 0))
    canvas.paste(rgba, ((canvas.size[0] - rgba.size[0]) // 2, 0), rgba)
    canvas.save(dst)
    print("saved", dst, canvas.size, "bbox", bbox)


if __name__ == "__main__":
    main()
