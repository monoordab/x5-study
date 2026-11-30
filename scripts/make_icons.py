"""Draws the X5 Plan app icons (PNG) for the PWA manifest — identity "Night · Ink":
a coral disc with the navy X5 mark, on a navy ground for maskable/Apple icons."""
from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "public" / "icons"
OUT.mkdir(parents=True, exist_ok=True)
NAVY, CORAL = (1, 3, 9), (255, 101, 66)


def quad(p0, p1, p2, n=24):
    return [((1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * p1[0] + t * t * p2[0],
             (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * p1[1] + t * t * p2[1]) for t in (i / n for i in range(n + 1))]


def stroke(d, pts, w):
    """Round-brush stroke: stamp discs densely along the polyline (clean joins at any angle)."""
    r = w / 2
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        steps = max(1, int(((x1 - x0) ** 2 + (y1 - y0) ** 2) ** 0.5 / (r * 0.15)))
        for i in range(steps + 1):
            x, y = x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps
            d.ellipse([x - r, y - r, x + r, y + r], fill=NAVY)


def mark(d, ox, oy, s):
    """The logo in its 120-unit box, placed at (ox, oy) scaled by s."""
    P = lambda x, y: (ox + x * s, oy + y * s)
    d.ellipse([*P(2, 2), *P(118, 118)], fill=CORAL)
    stroke(d, [P(30, 38), P(56, 82)], 12 * s)
    stroke(d, [P(56, 38), P(30, 82)], 12 * s)
    five = [P(92, 40), P(72, 40), P(69, 58)]
    five += quad(P(69, 58), P(75, 54), P(82, 55))[1:]
    five += quad(P(82, 55), P(93, 57), P(93, 68))[1:]
    five += quad(P(93, 68), P(93, 82), P(80, 82))[1:]
    five += quad(P(80, 82), P(71, 82), P(66, 75))[1:]
    stroke(d, five, 9 * s)


def draw(size, ground=False, inset=0.0):
    k = 4
    W = size * k
    img = Image.new("RGBA", (W, W), NAVY + (255,) if ground else (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    box = W * (1 - 2 * inset)
    mark(d, W * inset, W * inset, box / 120)
    return img.resize((size, size), Image.LANCZOS)


for size in (192, 512):
    draw(size).save(OUT / f"icon-{size}.png")
draw(512, ground=True, inset=0.16).save(OUT / "maskable-512.png")
draw(180, ground=True, inset=0.12).convert("RGB").save(OUT / "apple-touch-icon.png")
draw(64).save(OUT / "favicon.png")
print("icons:", sorted(p.name for p in OUT.iterdir()))
