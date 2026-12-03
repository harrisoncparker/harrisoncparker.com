"""Measure the reference images.

Usage: .venv/bin/python tools/ref_measure.py

- Crops refs/ref_{male,female}_{front,side}.png from refs/ref_sheet_source.png (if missing).
- Masks figure vs background, keeps largest component, fills holes -> refs/masks/.
- Normalises scale (top of mask -> soles = 1.80 m male / 1.68 m female), feet at z=0.
- Writes normalised masks at PPM px/m on a fixed canvas (shared with render_silhouette.py).
- Builds 1 cm width/depth profiles and landmarks -> refs/measurements.json.
- Draws refs/measurements_debug.png.
"""
import json
import os

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi
from skimage import measure, morphology

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REFS = os.path.join(ROOT, "refs")
MASKS = os.path.join(REFS, "masks")

HEIGHT = {"male": 1.80, "female": 1.68}
# Column bounds of each figure in the source sheet (found by background-difference scan).
CROPS = {
    ("male", "front"): (60, 556),
    ("male", "side"): (556, 790),
    ("female", "front"): (790, 1282),
    ("female", "side"): (1282, 1500),
}
PPM = 400  # canonical pixels per metre
CANVAS_W_M, CANVAS_H_M = 1.4, 2.0  # canvas in metres; x centred, z from 0 (bottom row)
DIFF_THRESH = 40


def canvas_shape():
    return int(round(CANVAS_H_M * PPM)), int(round(CANVAS_W_M * PPM))


def crop_refs():
    src = os.path.join(REFS, "ref_sheet_source.png")
    im = Image.open(src).convert("RGB")
    for (sex, view), (x0, x1) in CROPS.items():
        p = os.path.join(REFS, f"ref_{sex}_{view}.png")
        if not os.path.exists(p):
            im.crop((x0, 0, x1, im.height)).save(p)


def make_mask(img):
    a = np.asarray(img.convert("RGB")).astype(int)
    border = np.concatenate([a[:10].reshape(-1, 3), a[-10:].reshape(-1, 3),
                             a[:, :5].reshape(-1, 3), a[:, -5:].reshape(-1, 3)])
    bg = np.median(border, 0)
    m = np.abs(a - bg).sum(2) > DIFF_THRESH
    m = morphology.opening(m, morphology.disk(1)).astype(bool)
    lab = measure.label(m)
    if lab.max() == 0:
        raise RuntimeError("empty mask")
    biggest = np.argmax(np.bincount(lab.ravel())[1:]) + 1
    m = lab == biggest
    m = ndi.binary_fill_holes(m)
    return m


def runs(row):
    """Return list of (start, end) inclusive runs of True in a 1D bool array."""
    r = np.flatnonzero(np.diff(np.concatenate([[0], row.astype(np.int8), [0]])))
    return list(zip(r[0::2], r[1::2] - 1))


def normalise(mask, height_m, center_x_px):
    """Resample a mask so the figure is height_m tall at PPM, feet on bottom row, center at canvas mid."""
    ys = np.flatnonzero(mask.any(1))
    top, bot = ys[0], ys[-1]
    scale = (height_m * PPM) / (bot - top + 1)
    H, W = canvas_shape()
    out = np.zeros((H, W), bool)
    # inverse map canvas pixel -> source pixel (nearest)
    cy = np.arange(H)
    cx = np.arange(W)
    z_m = (H - 1 - cy + 0.5) / PPM  # canvas row -> z (m), bottom row = z 0
    x_m = (cx + 0.5) / PPM - CANVAS_W_M / 2
    src_y = np.round(bot - (z_m * PPM - 0.5) / scale).astype(int)
    src_x = np.round(center_x_px + x_m * PPM / scale).astype(int)
    vy = (src_y >= 0) & (src_y < mask.shape[0])
    vx = (src_x >= 0) & (src_x < mask.shape[1])
    sub = mask[np.ix_(src_y[vy], src_x[vx])]
    out[np.ix_(np.flatnonzero(vy), np.flatnonzero(vx))] = sub
    return out, scale


def z_of_row(r):
    H, _ = canvas_shape()
    return (H - 1 - r + 0.5) / PPM


def row_of_z(z):
    H, _ = canvas_shape()
    return int(round(H - 1 + 0.5 - z * PPM))


def x_of_col(c):
    return (c + 0.5) / PPM - CANVAS_W_M / 2


def front_analysis(m, Hm, chin_z, ankle_z):
    H, W = m.shape
    cc = W // 2
    rows = {}
    for r in range(H):
        rr = runs(m[r])
        if rr:
            rows[r] = rr
    top_r = min(rows)
    prof = []
    # per-row classification
    info = {}
    for r, rr in rows.items():
        z = z_of_row(r)
        centre = [s for s in rr if s[0] <= cc <= s[1]]
        info[r] = dict(z=z, runs=rr, centre=centre[0] if centre else None)

    def width(run):
        return (run[1] - run[0] + 1) / PPM

    # head width max in top 13%
    head_rows = [r for r in rows if z_of_row(r) > 0.87 * Hm]
    head_w = max(width(info[r]["centre"]) for r in head_rows if info[r]["centre"])
    # chin: the chin sits in front of the neck, so the front silhouette cannot show it.
    # Take the chin height from the side view (passed in as chin_z).
    chin_r = row_of_z(chin_z)
    # neck base: below the chin, first row where the width flares > 15% above the narrowest neck width
    band = [r for r in range(chin_r, row_of_z(chin_z - 0.06 * Hm)) if r in info and info[r]["centre"]]
    nmin = min(width(info[r]["centre"]) for r in band)
    nb_r = next(r for r in range(chin_r, H) if r in info and info[r]["centre"]
                and r > min(band, key=lambda r: width(info[r]["centre"])) - 1
                and width(info[r]["centre"]) > 1.15 * nmin)
    # neck: midpoint between chin and neck base (same definition as the side view)
    neck_r = (chin_r + nb_r) // 2
    neck_w = width(info[neck_r]["centre"])
    # shoulder: first row below neck where centre width > 2.4 * neck width
    sh_r = neck_r
    for r in range(neck_r, H):
        if r in info and info[r]["centre"] and width(info[r]["centre"]) > 2.4 * neck_w:
            sh_r = r
            break
    # armpit: first row below shoulder with >=3 runs and a centre run
    ap_r = None
    for r in range(sh_r, H):
        if r in info and len(info[r]["runs"]) >= 3 and info[r]["centre"]:
            ap_r = r
            break
    # crotch: first row below armpit where centre column is background and >=2 runs nearby
    cr_r = None
    for r in range(ap_r + 10, H):
        if r in info and info[r]["centre"] is None:
            cr_r = r
            break
    # torso widths between armpit and crotch (centre run only => arms excluded once separated)
    torso = [(r, width(info[r]["centre"])) for r in range(ap_r, cr_r) if info[r]["centre"]]
    # waist: narrowest in upper 70% of armpit->crotch
    span = cr_r - ap_r
    w_cands = [t for t in torso if ap_r + 0.25 * span <= t[0] <= ap_r + 0.75 * span]
    # waist: middle of the rows within 5 mm of the narrowest width (the waist is often a flat band)
    wmin = min(t[1] for t in w_cands)
    flat = [t[0] for t in w_cands if t[1] <= wmin + 0.005]
    waist_r = int(round(np.mean(flat)))
    waist_w = width(info[waist_r]["centre"])
    # hip: below the waist the outline keeps widening into the thighs, so the plain maximum sits
    # at the crotch. Use the first row that reaches 95% of the maximum width (top of the hip curve).
    h_cands = [t for t in torso if t[0] > waist_r]
    hmax = max(t[1] for t in h_cands)
    hip_r = next(t[0] for t in h_cands if t[1] >= 0.95 * hmax)
    hip_w = hmax

    # legs: below crotch, the two runs nearest centre
    def leg_runs(r):
        rr = info.get(r, {}).get("runs", [])
        left = [s for s in rr if s[1] < cc]
        right = [s for s in rr if s[0] > cc]
        L = max(left, key=lambda s: s[1]) if left else None
        R = min(right, key=lambda s: s[0]) if right else None
        return L, R

    leg_w = {}
    for r in range(cr_r, H):
        L, R = leg_runs(r)
        if L and R:
            leg_w[r] = 0.5 * (width(L) + width(R))
    knee_c = {r: w for r, w in leg_w.items() if 0.22 * Hm < z_of_row(r) < 0.34 * Hm}
    knee_r = min(knee_c, key=knee_c.get)
    # ankle: from the side view (top of the foot), where the foot outline meets the shin
    ank_r = min(leg_w, key=lambda r: abs(r - row_of_z(ankle_z)))

    # arms: outermost runs below armpit that are not the centre run and not the leg runs
    arm_pts = {"L": [], "R": []}
    for r in range(ap_r, H):
        rr = info.get(r, {}).get("runs", [])
        if len(rr) < 3:
            continue
        lo, hi = rr[0], rr[-1]
        if lo[1] < cc and (info[r]["centre"] is None or lo != info[r]["centre"]):
            arm_pts["L"].append((r, lo))
        if hi[0] > cc and (info[r]["centre"] is None or hi != info[r]["centre"]):
            arm_pts["R"].append((r, hi))
    fing_r = int(np.mean([max(p[0] for p in arm_pts[s]) for s in "LR"]))
    # wrist: narrowest horizontal arm run in band 55%..90% of armpit->fingertip
    def wrist(side):
        pts = arm_pts[side]
        a0, a1 = pts[0][0], pts[-1][0]
        # hand: widest run in the lower 30% of the arm (palm). Wrist: narrowest run in the
        # 15 cm above the palm, i.e. where the forearm meets the hand.
        w = lambda p: p[1][1] - p[1][0]
        low = [p for p in pts if p[0] >= a0 + 0.7 * (a1 - a0)]
        palm = max(low, key=w)[0]
        band = [p for p in pts if palm - 0.15 * PPM <= p[0] < palm]
        mn = min(w(p) for p in band)
        flat = [p[0] for p in band if w(p) <= mn + 1]
        return int(round(np.mean(flat)))
    wr_r = int(np.mean([wrist(s) for s in "LR"]))

    # arm angle: line fit through arm run centres from armpit to wrist (angle from vertical, deg)
    angs = []
    for s in "LR":
        pts = [p for p in arm_pts[s] if p[0] <= wr_r]
        y = np.array([p[0] for p in pts], float)
        x = np.array([0.5 * (p[1][0] + p[1][1]) for p in pts], float)
        k = np.polyfit(y, x, 1)[0]
        angs.append(np.degrees(np.arctan(abs(k))))
    arm_angle = float(np.mean(angs))
    # shoulder width: max centre width in band shoulder..armpit (includes deltoid)
    sh_w = max(width(info[r]["centre"]) for r in range(sh_r, ap_r) if info[r]["centre"])
    # shoulder joint x: half the shoulder width minus ~ arm radius
    arm_w = np.median([p[1][1] - p[1][0] + 1 for s in "LR" for p in arm_pts[s][:40]]) / PPM

    # profile (every 1 cm): body width excluding arms
    profile = []
    for zc in np.arange(0.0, Hm + 1e-6, 0.01):
        r = row_of_z(zc)
        if r not in info:
            profile.append([round(zc, 2), 0.0])
            continue
        if r >= cr_r:  # legs: outer extent of the two leg runs
            L, R = leg_runs(r)
            if L and R:
                w = (R[1] - L[0] + 1) / PPM
            else:
                w = 0.0
        elif info[r]["centre"]:
            w = width(info[r]["centre"])
        else:
            w = 0.0
        profile.append([round(zc, 2), round(w, 4)])
    leg_profile = [[round(z_of_row(r), 3), round(w, 4)] for r, w in sorted(leg_w.items())][::4]

    lm = {
        "top_of_head": z_of_row(top_r), "chin": z_of_row(chin_r), "neck": z_of_row(neck_r), "neck_base": z_of_row(nb_r),
        "shoulder": z_of_row(sh_r), "armpit": z_of_row(ap_r), "waist": z_of_row(waist_r),
        "hip": z_of_row(hip_r), "crotch": z_of_row(cr_r), "knee": z_of_row(knee_r),
        "ankle": z_of_row(ank_r), "wrist": z_of_row(wr_r), "fingertip": z_of_row(fing_r),
    }
    widths = {"head": head_w, "neck": neck_w, "shoulder": sh_w, "waist": waist_w, "hip": hip_w,
              "knee_leg": leg_w[knee_r], "ankle_leg": leg_w[ank_r], "arm_upper": float(arm_w)}
    # fingertip lateral x (avg abs)
    fx = []
    for s in "LR":
        p = max(arm_pts[s], key=lambda p: p[0])
        fx.append(abs(x_of_col(0.5 * (p[1][0] + p[1][1]))))
    extra = {"arm_angle_deg": arm_angle, "arm_angle_LR": [float(a) for a in angs],
             "fingertip_x": float(np.mean(fx))}
    return lm, widths, extra, profile, leg_profile


def side_analysis(m, Hm):
    H, W = m.shape
    cc = W // 2
    info = {}
    for r in range(H):
        rr = runs(m[r])
        if rr:
            info[r] = rr
    top_r = min(info)
    profile = []
    for zc in np.arange(0.0, Hm + 1e-6, 0.01):
        r = row_of_z(zc)
        rr = info.get(r, [])
        c = [s for s in rr if s[0] <= cc <= s[1]]
        if c:
            s = c[0]
            profile.append([round(zc, 2), round((s[1] - s[0] + 1) / PPM, 4),
                            round(x_of_col(s[0]), 4), round(x_of_col(s[1]), 4)])
        else:
            profile.append([round(zc, 2), 0.0, 0.0, 0.0])
    # Per-row edges in the head/neck band. Facing: the side the nose/chin sticks out to.
    def edges(r):
        c = [s for s in info.get(r, []) if s[0] <= cc <= s[1]]
        return (x_of_col(c[0][0]), x_of_col(c[0][1])) if c else None
    hb = [edges(r) for r in range(row_of_z(0.95 * Hm), row_of_z(0.88 * Hm)) if edges(r)]
    facing = 1 if np.mean([abs(e[1]) for e in hb]) > np.mean([abs(e[0]) for e in hb]) else -1
    def fr(r):  # front edge, + = forward
        e = edges(r); return facing * (e[1] if facing > 0 else e[0])
    def bk(r):  # back edge, more negative = further back
        e = edges(r); return facing * (e[0] if facing > 0 else e[1])
    rows = [r for r in range(row_of_z(0.93 * Hm), row_of_z(0.82 * Hm)) if edges(r) and edges(r + 1)]
    # chin: largest step back of the front edge going down (chin -> throat)
    chin_r = max(rows, key=lambda r: fr(r) - fr(r + 1))
    chin_z = z_of_row(chin_r)
    below = [r for r in range(chin_r + 2, row_of_z(chin_z - 0.10 * Hm)) if edges(r)]
    # neck base, front: first row after the throat minimum where the front edge moves forward > 4 mm
    fmin_r = min(below, key=fr)
    nb_front = next(r for r in below if r > fmin_r and fr(r) > fr(fmin_r) + 0.004)
    # neck base, back: first row where the back edge moves back > 5 mm from its value at the chin
    b0 = bk(chin_r + 2)
    nb_back = next(r for r in below if bk(r) < b0 - 0.005)
    nb_r = (nb_front + nb_back) // 2
    neck_r = (chin_r + nb_r) // 2
    e = edges(neck_r)
    nk = (z_of_row(neck_r), e[1] - e[0])
    # ankle: going up from the sole, first height where the depth falls to 1.5x the
    # narrowest shin depth (the foot has blended into the leg); linear interpolation.
    shin = min(p[1] for p in profile if 0.07 * Hm < p[0] < 0.13 * Hm)
    lim = 1.5 * shin
    i = next(i for i, p in enumerate(profile) if p[0] > 0.01 and p[1] <= lim)
    a, b = profile[i - 1], profile[i]
    az = a[0] + (a[1] - lim) / (a[1] - b[1]) * (b[0] - a[0])
    ank = [az, lim]
    head = max((p for p in profile if p[0] > 0.87 * Hm), key=lambda p: p[1])
    chest = max((p for p in profile if 0.68 * Hm < p[0] < 0.78 * Hm), key=lambda p: p[1])
    waist = min((p for p in profile if 0.55 * Hm < p[0] < 0.65 * Hm), key=lambda p: p[1])
    hip = max((p for p in profile if 0.45 * Hm < p[0] < 0.56 * Hm), key=lambda p: p[1])
    knee = min((p for p in profile if 0.22 * Hm < p[0] < 0.34 * Hm), key=lambda p: p[1])
    foot_len = profile[2][1]
    lm = {"top_of_head": z_of_row(top_r), "chin": chin_z, "neck": nk[0], "neck_base": z_of_row(nb_r), "ankle": ank[0], "knee": knee[0],
          "waist": waist[0], "hip": hip[0], "chest": chest[0]}
    depths = {"head": head[1], "neck": nk[1], "chest": chest[1], "waist": waist[1], "hip": hip[1],
              "knee": knee[1], "ankle": ank[1], "foot_length": foot_len}
    return lm, depths, profile


def main():
    os.makedirs(MASKS, exist_ok=True)
    crop_refs()
    out = {"ppm": PPM, "canvas_m": [CANVAS_W_M, CANVAS_H_M], "units": "m", "z_up": True}
    dbg_tiles = []
    for sex in ("male", "female"):
        Hm = HEIGHT[sex]
        out[sex] = {"height": Hm}
        for view in ("side", "front"):
            img = Image.open(os.path.join(REFS, f"ref_{sex}_{view}.png"))
            m = make_mask(img)
            Image.fromarray((m * 255).astype(np.uint8)).save(os.path.join(MASKS, f"{sex}_{view}_raw.png"))
            ys = np.flatnonzero(m.any(1))
            if view == "front":
                # centre on X=0: midpoint of mask's lateral extent in lower legs + torso average
                xs = np.flatnonzero(m.any(0))
                cx = 0.5 * (xs[0] + xs[-1])
            else:
                # centre on ankle: centre of the narrowest run in the 4..11% height band
                bot, top = ys[-1], ys[0]
                h = bot - top
                best = None
                for r in range(int(bot - 0.11 * h), int(bot - 0.04 * h)):
                    rr = runs(m[r])
                    if rr:
                        s = max(rr, key=lambda s: s[1] - s[0])
                        w = s[1] - s[0]
                        if best is None or w < best[0]:
                            best = (w, 0.5 * (s[0] + s[1]))
                cx = best[1]
            nm, scale = normalise(m, Hm, cx)
            Image.fromarray((nm * 255).astype(np.uint8)).save(os.path.join(MASKS, f"{sex}_{view}.png"))
            if view == "front":
                lm, widths, extra, prof, legp = front_analysis(nm, Hm, out[sex]["side"]["landmarks"]["chin"], out[sex]["side"]["landmarks"]["ankle"])
                out[sex]["front"] = {"landmarks": lm, "widths": widths, **extra, "chin_source": "side view",
                                     "src_px_per_m": float((ys[-1] - ys[0] + 1) / Hm),
                                     "profile_width": prof, "leg_width_profile": legp}
            else:
                lm, depths, prof = side_analysis(nm, Hm)
                out[sex]["side"] = {"landmarks": lm, "depths": depths,
                                    "src_px_per_m": float((ys[-1] - ys[0] + 1) / Hm),
                                    "profile_depth": prof}
            dbg_tiles.append((sex, view, nm, out[sex][view]["landmarks"]))
    with open(os.path.join(REFS, "measurements.json"), "w") as f:
        json.dump(out, f, indent=1, default=float)
    dbg_tiles.sort(key=lambda t: (t[0] != "male", t[1] != "front"))
    draw_debug(dbg_tiles)
    print(json.dumps({s: {v: out[s][v]["landmarks"] for v in ("front", "side")} for s in ("male", "female")},
                     indent=1, default=lambda x: round(float(x), 3)))
    print({s: out[s]["front"]["arm_angle_deg"] for s in ("male", "female")})


def draw_debug(tiles):
    H, W = canvas_shape()
    sheet = Image.new("RGB", (W * len(tiles), H + 30), (255, 255, 255))
    colors = {"top_of_head": (230, 0, 0), "chin": (255, 120, 0), "neck": (200, 160, 0), "neck_base": (90, 90, 0),
              "shoulder": (0, 160, 0), "armpit": (0, 120, 200), "waist": (120, 0, 200),
              "hip": (200, 0, 150), "crotch": (0, 0, 0), "knee": (0, 150, 150), "ankle": (150, 80, 0),
              "wrist": (255, 0, 255), "fingertip": (0, 200, 255), "chest": (0, 90, 0)}
    for i, (sex, view, nm, lm) in enumerate(tiles):
        ref = Image.open(os.path.join(REFS, f"ref_{sex}_{view}.png")).convert("RGB")
        # draw the mask shaded grey with landmark lines
        tile = np.full((H, W, 3), 245, np.uint8)
        tile[nm] = (170, 170, 170)
        t = Image.fromarray(tile)
        d = ImageDraw.Draw(t)
        for z10 in range(0, 21):  # 10 cm grid
            r = row_of_z(z10 / 10)
            d.line([(0, r), (12, r)], fill=(120, 120, 120))
        d.line([(W // 2, 0), (W // 2, H)], fill=(200, 200, 255))
        for j, (k, z) in enumerate(sorted(lm.items(), key=lambda kv: -kv[1])):
            r = row_of_z(z)
            c = colors.get(k, (0, 0, 0))
            d.line([(20, r), (W - 20, r)], fill=c, width=1)
            d.text((W - 150 if j % 2 else 22, r - 11), f"{k} {z:.3f}", fill=c)
        sheet.paste(t, (i * W, 30))
        ImageDraw.Draw(sheet).text((i * W + 10, 8), f"{sex} {view}", fill=(0, 0, 0))
    sheet.save(os.path.join(REFS, "measurements_debug.png"))


if __name__ == "__main__":
    main()
