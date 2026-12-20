#!/usr/bin/env python3
"""Generate PNG icons for the PWA manifest (no external assets needed)."""
from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "assets"
C0 = (255, 122, 165)   # #ff7aa5
C1 = (255, 178, 107)   # #ffb26b
HEART = (255, 92, 138)  # #ff5c8a


def heart(d, cx, cy, r, color):
    d.ellipse([cx - r * 1.75, cy - r * 0.95, cx - r * 0.05, cy + r * 0.75], fill=color)
    d.ellipse([cx + r * 0.05, cy - r * 0.95, cx + r * 1.75, cy + r * 0.75], fill=color)
    d.polygon([(cx - r * 1.65, cy + r * 0.15), (cx + r * 1.65, cy + r * 0.15), (cx, cy + r * 2.1)], fill=color)


def make(size: int) -> Image.Image:
    # диагональный градиент #
    grad = Image.new("RGBA", (size, size))
    px = grad.load()
    for y in range(size):
        for x in range(size):
            k = (x + y) / (2.0 * (size - 1))
            px[x, y] = (
                int(C0[0] + (C1[0] - C0[0]) * k),
                int(C0[1] + (C1[1] - C0[1]) * k),
                int(C0[2] + (C1[2] - C0[2]) * k),
                255,
            )
    mask = Image.new("L", (size, size), 0)
    md = ImageDraw.Draw(mask)
    md.rounded_rectangle([0, 0, size - 1, size - 1], radius=int(size * 0.22), fill=255)
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    img.paste(grad, (0, 0), mask)

    d = ImageDraw.Draw(img, "RGBA")
    s = size / 512.0
    # штрихи скорости слева
    for x0, y0, w in ((78, 186, 74), (104, 250, 60), (88, 314, 46)):
        d.rounded_rectangle([x0 * s, y0 * s, (x0 + w) * s, (y0 + 24) * s], radius=12 * s, fill=(255, 255, 255, 215))
    # большое сердце
    heart(d, 318 * s, 232 * s, 66 * s, (255, 255, 255, 255))
    # маленькое сердечко внутри
    heart(d, 318 * s, 246 * s, 30 * s, HEART + (255,))
    return img


if __name__ == "__main__":
    for sz in (512, 180):
        out = OUT / f"icon-{sz}.png"
        make(sz).save(out)
        print(out)
