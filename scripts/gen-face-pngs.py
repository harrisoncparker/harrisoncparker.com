"""Generate the face-feature PNGs used by /characters.

Run: python3 scripts/gen-face-pngs.py
Output: public/characters/face/*.png
All art is white/grey on transparent so the app can tint it at runtime
(brows -> hair colour, mouth -> lip colour, iris -> eye colour).
Replace any PNG with your own art (same size) to restyle the faces.
"""
import math, os
from PIL import Image, ImageDraw

OUT = os.path.join(os.path.dirname(__file__), "..", "public", "characters", "face")
SS = 4  # supersample


def canvas(w, h):
    im = Image.new("RGBA", (w * SS, h * SS), (0, 0, 0, 0))
    return im, ImageDraw.Draw(im)


def save(im, name, w, h):
    im.resize((w, h), Image.LANCZOS).save(os.path.join(OUT, name))


# ---------------- eyes (256x128, outer corner at +x) ----------------
EW, EH = 256, 128
EYES = {
    #        top amp, bottom amp, top power, bottom power, tilt, peak shift
    "round":  (0.62, 0.52, 0.55, 0.6, 0.0, 0.0),
    "almond": (0.52, 0.32, 0.8, 0.9, 0.12, -0.15),
    "hooded": (0.36, 0.36, 0.45, 0.8, 0.04, 0.1),
    "wide":   (0.7, 0.6, 0.65, 0.65, -0.04, 0.0),
}


def lid(x, amp, power, shift):
    # x in [-1,1]; shifted peak
    t = (x - shift) / (1 - shift if x >= shift else 1 + shift)
    return amp * max(0.0, 1 - t * t) ** power


def eye_pts(style, n=48):
    ta, ba, tp, bp, tilt, sh = EYES[style]
    top, bot = [], []
    for i in range(n + 1):
        x = -1 + 2 * i / n
        top.append((x, -lid(x, ta, tp, sh) - tilt * x))
        bot.append((x, lid(x, ba, bp, -sh * 0.5) - tilt * x))
    return top, bot


def to_px(p, w=EW, h=EH, s=82):
    return ((w / 2 + p[0] * s) * SS, (h / 2 + p[1] * s) * SS)


for style in EYES:
    top, bot = eye_pts(style)
    im, d = canvas(EW, EH)
    d.polygon([to_px(p) for p in top + bot[::-1]], fill=(244, 240, 232, 255))
    save(im, f"eye-{style}-sclera.png", EW, EH)

    im, d = canvas(EW, EH)
    # upper lash line, thicker toward the outer corner, with a small flick
    for i in range(len(top) - 1):
        x = top[i][0]
        wpx = (5 + 6 * (x + 1) / 2) * SS
        d.line([to_px(top[i]), to_px(top[i + 1])], fill=(25, 18, 16, 255), width=int(wpx))
    ox, oy = top[-1]
    d.line([to_px((ox - 0.05, oy)), to_px((ox + 0.14, oy - 0.16))], fill=(25, 18, 16, 255), width=7 * SS)
    # soft lower line
    for i in range(len(bot) - 1):
        d.line([to_px(bot[i]), to_px(bot[i + 1])], fill=(25, 18, 16, 150), width=3 * SS)
    # highlight (sits above the iris)
    cx, cy = to_px((-0.14, -0.12))
    r = 7 * SS
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(255, 255, 255, 255))
    save(im, f"eye-{style}-lash.png", EW, EH)

# expression eyes ------------------------------------------------------
# happy: closed upward arc, no sclera/iris
im, d = canvas(EW, EH)
save(im, "eye-happy-sclera.png", EW, EH)
im, d = canvas(EW, EH)
pts = [(-0.95 + 1.9 * i / 30, 0.18 - 0.42 * math.sin(math.pi * i / 30)) for i in range(31)]
for i in range(30):
    d.line([to_px(pts[i]), to_px(pts[i + 1])], fill=(25, 18, 16, 255), width=9 * SS)
save(im, "eye-happy-lash.png", EW, EH)

# sleepy: almond cut flat by a heavy upper lid
top, bot = eye_pts("almond")
lidY = -0.12
ctop = [(x, max(y, lidY)) for x, y in top]
im, d = canvas(EW, EH)
d.polygon([to_px(p) for p in ctop + bot[::-1]], fill=(244, 240, 232, 255))
save(im, "eye-sleepy-sclera.png", EW, EH)
im, d = canvas(EW, EH)
for i in range(len(ctop) - 1):
    d.line([to_px(ctop[i]), to_px(ctop[i + 1])], fill=(25, 18, 16, 255), width=11 * SS)
for i in range(len(bot) - 1):
    d.line([to_px(bot[i]), to_px(bot[i + 1])], fill=(25, 18, 16, 150), width=3 * SS)
save(im, "eye-sleepy-lash.png", EW, EH)

# iris: greyscale, tinted by eye colour, clipped to the sclera
im, d = canvas(EW, EH)
cx, cy = to_px((0, 0.04))
for r, g in [(37, 90), (32, 150), (25, 190)]:
    d.ellipse([cx - r * SS, cy - r * SS, cx + r * SS, cy + r * SS], fill=(g, g, g, 255))
d.ellipse([cx - 14 * SS, cy - 14 * SS, cx + 14 * SS, cy + 14 * SS], fill=(12, 10, 10, 255))
save(im, "iris.png", EW, EH)

# ---------------- brows (256x64, outer end at +x) ----------------
BW, BH = 256, 64
BROWS = {
    #          thickness inner, thickness outer, arch, lift outer
    "thin":     (7, 4, 0.12, 0.05),
    "straight": (13, 9, 0.02, 0.0),
    "arched":   (12, 6, 0.3, 0.1),
    "thick":    (22, 15, 0.1, 0.02),
}
for style, (ti, to, arch, lift) in BROWS.items():
    im, d = canvas(BW, BH)
    up, dn = [], []
    n = 32
    for i in range(n + 1):
        x = -1 + 2 * i / n
        y = -arch * (1 - ((x - 0.2) / 1.2) ** 2) * 40 - lift * x * 40
        th = ti + (to - ti) * (x + 1) / 2
        th *= 1 - 0.55 * max(0, x - 0.6) / 0.4  # taper outer tip
        px = BW / 2 + x * 110
        up.append((px * SS, (BH / 2 + y - th / 2) * SS))
        dn.append((px * SS, (BH / 2 + y + th / 2) * SS))
    d.polygon(up + dn[::-1], fill=(255, 255, 255, 255))
    save(im, f"brow-{style}.png", BW, BH)

# ---------------- mouths (256x128, centred) ----------------
MW, MH = 256, 128
MOUTHS = {
    #         width, upper lip h, lower lip h, corner lift, asym
    "neutral": (0.8, 0.14, 0.2, 0.0, 0.0),
    "smile":   (0.9, 0.12, 0.18, 0.16, 0.0),
    "full":    (0.85, 0.24, 0.32, 0.02, 0.0),
    "smirk":   (0.8, 0.13, 0.19, 0.0, 0.16),
    "frown":   (0.75, 0.13, 0.18, -0.13, 0.0),
}
def mouth_open(name, w, h, lift, teeth):
    im, d = canvas(MW, MH)
    s = 100
    P = lambda p: ((MW / 2 + p[0] * s) * SS, (MH / 2 + p[1] * s) * SS)
    n = 30
    up = [(-w + 2 * w * i / n, -h * 0.35 * (1 - ((2 * i / n) - 1) ** 2) - lift * ((2 * i / n) - 1) ** 2) for i in range(n + 1)]
    lo = [(-w + 2 * w * i / n, h * (1 - ((2 * i / n) - 1) ** 2) ** 0.8 - lift * ((2 * i / n) - 1) ** 2) for i in range(n + 1)]
    poly = [P(p) for p in up + lo[::-1]]
    d.polygon(poly, fill=(255, 255, 255, 255))  # lips (tinted)
    inner = [(x * 0.82, y * 0.7) for x, y in up] + [(x * 0.82, y * 0.72) for x, y in lo[::-1]]
    d.polygon([P(p) for p in inner], fill=(60, 30, 34, 255))
    if teeth:
        tt = [(x * 0.7, y * 0.7 + 0.01) for x, y in up] + [(x * 0.7, y * 0.7 + 0.08) for x, y in up[::-1]]
        d.polygon([P(p) for p in tt], fill=(250, 250, 250, 255))
    save(im, f"mouth-{name}.png", MW, MH)


mouth_open("grin", 0.85, 0.36, 0.12, True)
mouth_open("o", 0.32, 0.34, 0.0, False)

for style, (mw, uh, lh, lift, asym) in MOUTHS.items():
    im, d = canvas(MW, MH)
    s = 100
    n = 40
    line, upper, lower = [], [], []
    for i in range(n + 1):
        x = -mw + 2 * mw * i / n
        t = x / mw
        y = -lift * t * t - asym * max(0, t) ** 2
        line.append((x, y))
        bump = 1 - t * t
        cupid = 0.25 * math.exp(-((abs(t) - 0.28) ** 2) / 0.02)  # cupid's bow peaks
        upper.append((x, y - uh * (bump ** 0.7) * (0.75 + cupid)))
        lower.append((x, y + lh * bump ** 0.8))
    P = lambda p: ((MW / 2 + p[0] * s) * SS, (MH / 2 + p[1] * s) * SS)
    d.polygon([P(p) for p in upper + lower[::-1]], fill=(255, 255, 255, 255))
    for i in range(n):
        d.line([P(line[i]), P(line[i + 1])], fill=(70, 50, 50, 255), width=5 * SS)
    save(im, f"mouth-{style}.png", MW, MH)

print("ok", sorted(os.listdir(OUT)))
