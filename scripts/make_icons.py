"""Draws the X5 app icons (PNG) for the PWA manifest."""
from PIL import Image, ImageDraw, ImageFont
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "public" / "icons"
OUT.mkdir(exist_ok=True)
BG, X, FIVE = (22, 26, 36), (143, 155, 255), (224, 176, 74)
FONT = "C:/Windows/Fonts/seguibl.ttf"


def draw(size: int, maskable: bool = False) -> Image.Image:
    s = 4  # supersample for smooth edges
    W = size * s
    img = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if maskable:
        d.rectangle([0, 0, W, W], fill=BG)
        pad = W * 0.2  # keep the mark inside the safe zone
    else:
        d.rounded_rectangle([0, 0, W - 1, W - 1], radius=int(W * 0.23), fill=BG)
        pad = W * 0.12
    inner = W - 2 * pad
    # X on the left half, 5 on the right half (as in the in-app logo)
    stroke = int(inner * 0.11)
    x0, x1 = pad + inner * 0.06, pad + inner * 0.46
    y0, y1 = pad + inner * 0.2, pad + inner * 0.8
    for a, b in (((x0, y0), (x1, y1)), ((x1, y0), (x0, y1))):
        d.line([a, b], fill=X, width=stroke)
        for p in (a, b):
            r = stroke / 2
            d.ellipse([p[0] - r, p[1] - r, p[0] + r, p[1] + r], fill=X)
    font = ImageFont.truetype(FONT, int(inner * 0.62))
    cx, cy = pad + inner * 0.76, pad + inner * 0.5
    d.text((cx, cy), "5", font=font, fill=FIVE, anchor="mm")
    return img.resize((size, size), Image.LANCZOS)


for size in (192, 512):
    draw(size).save(OUT / f"icon-{size}.png")
draw(512, maskable=True).save(OUT / "maskable-512.png")
draw(180, maskable=True).convert("RGB").save(OUT / "apple-touch-icon.png")
draw(64).save(OUT / "favicon.png")
print("icons:", sorted(p.name for p in OUT.iterdir()))
