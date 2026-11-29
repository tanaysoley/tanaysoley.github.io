"""Draw the lagoon theme: flat colour blocks, no outlines, palette below.

Run from anywhere:  python make.py
Needs Pillow and numpy. Writes the PNGs next to this file.

Everything is drawn at 4x and scaled down, so the shapes keep clean edges.
Background strips are seamless left to right (whole periods, wrapped trees).
"""
import math
import random
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent
SS = 4  # supersampling

SKY = '#A8E6DB'        # sky, light atmosphere
TURQUOISE = '#4DB6AC'  # distant silhouettes
MID = '#2A8CAB'        # midground
BLUE = '#1B5E72'       # foreground objects
NAVY = '#0B2F44'       # shadows, silhouettes
SUN = '#F9E08C'        # light, glow, accents
CORAL = '#E4573E'      # focal accent: the ball, the fail flash


def rgb(hex_, a=255):
    hex_ = hex_.lstrip('#')
    return tuple(int(hex_[i:i + 2], 16) for i in (0, 2, 4)) + (a,)


def mix(a, b, t):
    ca, cb = rgb(a), rgb(b)
    return '#' + ''.join(f'{round(ca[i] + (cb[i] - ca[i]) * t):02x}' for i in range(3))


class Canvas:
    """A supersampled RGBA image with a few flat-shape helpers."""

    def __init__(self, w, h, fill=(0, 0, 0, 0)):
        self.w, self.h = w, h
        self.im = Image.new('RGBA', (w * SS, h * SS), fill)
        self.d = ImageDraw.Draw(self.im)

    def layer(self, alpha):
        """Draw on a fresh layer and composite it at `alpha` (for soft halos)."""
        return _Layer(self, alpha)

    def circle(self, x, y, r, color, wrap=False):
        for dx in ((-self.w, 0, self.w) if wrap else (0,)):
            cx = x + dx
            self.d.ellipse([(cx - r) * SS, (y - r) * SS, (cx + r) * SS, (y + r) * SS], fill=rgb(color))

    def ellipse(self, box, color):
        x0, y0, x1, y1 = box
        self.d.ellipse([x0 * SS, y0 * SS, x1 * SS, y1 * SS], fill=rgb(color))

    def rect(self, box, color, radius=0):
        x0, y0, x1, y1 = box
        self.d.rounded_rectangle([x0 * SS, y0 * SS, x1 * SS, y1 * SS], radius=radius * SS, fill=rgb(color))

    def poly(self, pts, color, wrap=False):
        for dx in ((-self.w, 0, self.w) if wrap else (0,)):
            self.d.polygon([((x + dx) * SS, y * SS) for x, y in pts], fill=rgb(color))

    def save(self, name):
        im = self.im.resize((self.w, self.h), Image.LANCZOS)
        im.save(OUT / name, optimize=True)
        print(f'{name:16} {im.size}')


class _Layer:
    def __init__(self, base, alpha):
        self.base, self.alpha = base, alpha

    def __enter__(self):
        self.c = Canvas(self.base.w, self.base.h)
        return self.c

    def __exit__(self, *exc):
        a = np.asarray(self.c.im).copy()
        a[..., 3] = (a[..., 3] * self.alpha).astype(np.uint8)
        self.base.im.alpha_composite(Image.fromarray(a))


def ridge(w, base, waves, phase=0.0):
    """Seamless skyline: y at each x from whole-period sine waves."""
    def y(x):
        return base + sum(a * math.sin(2 * math.pi * k * x / w + phase + i * 1.9)
                          for i, (k, a) in enumerate(waves))
    return y


def hill_poly(w, h, y):
    return [(0, h)] + [(x, y(x)) for x in range(0, w + 1, 4)] + [(w, h)]


# --------------------------------------------------------------------- scenery

def sky():
    W = H = 1024
    c = Canvas(W, H)
    top, bottom = mix(SKY, MID, 0.12), mix(SKY, '#ffffff', 0.35)
    for y in range(H):  # subtle vertical gradient
        c.rect((0, y, W, y + 1), mix(top, bottom, (y / H) ** 1.4))
    # The sun sits where both a portrait phone and a wide screen still see it.
    sx, sy, sr = 690, 390, 58
    for r, a in ((sr * 2.3, 0.10), (sr * 1.65, 0.18)):
        with c.layer(a) as l:
            l.circle(sx, sy, r, SUN)
    c.circle(sx, sy, sr, SUN)
    # Flat clouds: overlapping circles on a rounded base.
    cloud = mix(SKY, '#ffffff', 0.55)
    for cx, cy, s in ((380, 330, 1.0), (820, 520, 0.75), (300, 600, 0.6), (560, 220, 0.5)):
        with c.layer(0.85) as l:
            l.rect((cx - 70 * s, cy - 10 * s, cx + 70 * s, cy + 14 * s), cloud, radius=12 * s)
            l.circle(cx - 28 * s, cy - 8 * s, 26 * s, cloud)
            l.circle(cx + 14 * s, cy - 18 * s, 34 * s, cloud)
            l.circle(cx + 46 * s, cy - 2 * s, 18 * s, cloud)
    c.save('bg-sky.png')


def lollipop(c, x, ground, size, color):
    c.rect((x - size * 0.07, ground - size * 1.1, x + size * 0.07, ground + 4), color)
    c.circle(x, ground - size * 1.25, size * 0.5, color, wrap=True)


def pine(c, x, ground, size, color):
    c.rect((x - size * 0.06, ground - size * 0.4, x + size * 0.06, ground + 4), color)
    for i, k in enumerate((1.0, 0.8, 0.6)):
        base = ground - size * (0.3 + 0.42 * i)
        c.poly([(x - size * 0.42 * k, base), (x + size * 0.42 * k, base), (x, base - size * 0.75 * k)], color, wrap=True)


def bush(c, x, ground, size, color):
    c.circle(x - size * 0.35, ground - size * 0.15, size * 0.35, color, wrap=True)
    c.circle(x + size * 0.2, ground - size * 0.25, size * 0.45, color, wrap=True)


def far():
    W, H = 2048, 640
    c = Canvas(W, H)
    pale = mix(SKY, TURQUOISE, 0.4)
    back = ridge(W, 330, [(2, 70), (5, 28), (9, 10)])
    c.poly(hill_poly(W, H, back), pale)
    front = ridge(W, 430, [(3, 45), (7, 16)], phase=1.3)
    c.poly(hill_poly(W, H, front), TURQUOISE)
    rnd = random.Random(4)
    x = 40
    while x < W:
        kind = rnd.random()
        size = rnd.uniform(40, 70)
        ground = front(x) + 6
        if kind < 0.45:
            lollipop(c, x, ground, size, TURQUOISE)
        elif kind < 0.75:
            pine(c, x, ground, size * 1.3, TURQUOISE)
        x += rnd.uniform(90, 260)
    c.save('bg-far.png')


def near():
    W, H = 2048, 420
    c = Canvas(W, H)
    y = ridge(W, 230, [(2, 38), (5, 18), (11, 6)], phase=0.6)
    c.poly(hill_poly(W, H, y), MID)
    rnd = random.Random(9)
    x = 60
    while x < W:
        kind = rnd.random()
        size = rnd.uniform(50, 85)
        ground = y(x) + 8
        if kind < 0.4:
            pine(c, x, ground, size * 1.4, MID)
        elif kind < 0.7:
            lollipop(c, x, ground, size, MID)
        else:
            bush(c, x, ground, size, MID)
        x += rnd.uniform(70, 200)
    c.save('bg-near.png')


# ---------------------------------------------------------------------- tunnel

def tile(name, base, dots, seed):
    """Seamless 256 tile: a flat colour with a few soft, rounded blocks."""
    S = 256
    c = Canvas(S, S, rgb(base))
    rnd = random.Random(seed)
    for color, n, rmin, rmax in dots:
        for _ in range(n):
            x, y, r = rnd.uniform(0, S), rnd.uniform(0, S), rnd.uniform(rmin, rmax)
            for dy in (-S, 0, S):
                c.circle(x, y + dy, r, color, wrap=True)
    c.save(name)


def trim_rgba(u, v):
    """The wall trim as a function of u (along the wall, px of a 256x32 strip)
    and v (distance from the passage into the rock). Rock above is left
    transparent: a lip of turquoise at the passage, a band of blue teal with
    rounded bumps on its rock side."""
    out = np.zeros(u.shape + (4,), np.uint8)
    bump = 12 + 9 * np.abs(np.sin(np.pi * u / 32))  # 8 bumps per 256 px
    band = v < bump
    lip = v < 6
    out[band] = rgb(BLUE)
    out[lip] = rgb(TURQUOISE)
    return out


def trim():
    H, W = 32 * SS, 256 * SS
    yy, xx = np.mgrid[0:H, 0:W] / SS
    a = trim_rgba(xx, 32 - yy)
    Image.fromarray(a).resize((256, 32), Image.LANCZOS).save(OUT / 'edge.png', optimize=True)
    print('edge.png         (256, 32)')
    # Outside corner: the trim along the bottom and the right, mitred on the
    # diagonal; the corner point is the bottom-right corner.
    S = 32 * SS
    yy, xx = np.mgrid[0:S, 0:S] / SS
    db, dr = 32 - yy, 32 - xx
    a = np.where((db <= dr)[..., None], trim_rgba(xx, db), trim_rgba(yy, dr))
    Image.fromarray(a.astype(np.uint8)).resize((32, 32), Image.LANCZOS).save(OUT / 'corner-out.png', optimize=True)
    print('corner-out.png   (32, 32)')
    Image.new('RGBA', (4, 4)).save(OUT / 'corner-in.png')


# ----------------------------------------------------------------------- props

def ball(name, sing=False, hit=False):
    """The ball is coral; singing gives it soft rings, a crash squashes it darker."""
    S = 256
    c = Canvas(S, S)
    cx = cy = S / 2
    R = S * 0.3  # ballFill 0.6
    if sing:
        for r, a in ((R * 1.62, 0.16), (R * 1.3, 0.3)):
            with c.layer(a) as l:
                l.circle(cx, cy, r, CORAL)
    if hit:
        dark = mix(CORAL, NAVY, 0.3)
        c.ellipse((cx - R * 1.2, cy - R * 0.55, cx + R * 1.2, cy + R * 0.9), dark)
        with c.layer(0.5) as l:
            l.ellipse((cx - R * 0.75, cy - R * 0.4, cx - R * 0.1, cy - R * 0.05), mix(CORAL, '#ffffff', 0.3))
    else:
        c.circle(cx, cy, R, mix(CORAL, NAVY, 0.22))          # shade on the lower right
        c.circle(cx - R * 0.12, cy - R * 0.12, R * 0.9, CORAL)
        with c.layer(0.7) as l:
            l.circle(cx - R * 0.38, cy - R * 0.38, R * 0.22, mix(CORAL, '#ffffff', 0.55))
    c.save(name)


def gate():
    W, H = 192, 288
    c = Canvas(W, H)
    c.rect((10, 70, W - 10, H), BLUE)
    c.circle(W / 2, 96, W / 2 - 10, BLUE)
    with c.layer(0.35) as l:
        l.rect((20, 92, W - 20, H), SUN)
        l.circle(W / 2, 98, W / 2 - 22, SUN)
    c.rect((36, 110, W - 36, H), SUN)
    c.circle(W / 2, 110, W / 2 - 36, SUN)
    c.save('exit.png')


def spark():
    S = 64
    c = Canvas(S, S)
    with c.layer(0.4) as l:
        l.circle(S / 2, S / 2, 28, SUN)
    c.circle(S / 2, S / 2, 14, mix(SUN, '#ffffff', 0.5))
    c.save('spark.png')


def main():
    sky()
    far()
    near()
    tile('rock.png', NAVY, [(mix(NAVY, BLUE, 0.18), 7, 22, 46), (mix(NAVY, BLUE, 0.1), 10, 8, 18)], 3)
    tile('passage.png', mix(BLUE, MID, 0.35), [(mix(BLUE, MID, 0.45), 6, 18, 40), (mix(BLUE, MID, 0.55), 14, 2, 4)], 5)
    trim()
    ball('ball-idle.png')
    ball('ball-sing.png', sing=True)
    ball('ball-hit.png', hit=True)
    gate()
    spark()


if __name__ == '__main__':
    main()
