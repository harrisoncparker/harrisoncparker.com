"""Compare model silhouettes with the ref masks.

Metrics per view: IoU, mean/max profile error (cm) per region (head, torso, arms, legs),
landmark z errors (same detector code as tools/ref_measure.py, run on the model mask),
arm-angle error. Overlays: ref grey, model outline red, model-only red fill, ref-only blue fill.

Usage (library): compare(sex, front_mask, side_mask, out_dir) -> metrics dict
"""
import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ref_measure as RM  # noqa: E402
from masklib import arm_samples, front_centre_width, side_edges  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def iou(a, b):
    return float((a & b).sum() / max((a | b).sum(), 1))


def overlay(ref, mod, label):
    H, W = ref.shape
    img = np.full((H, W, 3), 255, np.uint8)
    img[ref & mod] = (175, 175, 175)
    img[ref & ~mod] = (90, 140, 235)   # too little (ref only): blue
    img[mod & ~ref] = (240, 110, 100)  # too much (model only): red
    edge = mod & ~ndi.binary_erosion(mod)
    img[ndi.binary_dilation(edge)] = (200, 0, 0)
    im = Image.fromarray(img)
    d = ImageDraw.Draw(im)
    for z10 in range(0, 20):
        r = RM.row_of_z(z10 / 10)
        d.line([(0, r), (10, r)], fill=(100, 100, 100))
    d.text((8, 8), label, fill=(0, 0, 0))
    return im


def region_of(z, L):
    if z > L["chin"]:
        return "head"
    if z > L["crotch"]:
        return "torso"
    return "legs"


def stats(v):
    v = np.array(v) * 100
    return {"mean_cm": round(float(v.mean()), 2), "max_cm": round(float(v.max()), 2)} if len(v) else None


def compare(sex, fm, sm, out_dir, tag=""):
    meas = json.load(open(os.path.join(ROOT, "refs", "measurements.json")))[sex]
    rf = np.array(Image.open(os.path.join(ROOT, "refs", "masks", f"{sex}_front.png"))) > 0
    rs = np.array(Image.open(os.path.join(ROOT, "refs", "masks", f"{sex}_side.png"))) > 0
    Hm = meas["height"]
    LF = dict(meas["front"]["landmarks"]); LF["chin"] = meas["side"]["landmarks"]["chin"]
    out = {"front": {"iou": iou(rf, fm)}, "side": {"iou": iou(rs, sm)}}
    # profiles
    fe = {"head": [], "torso": [], "legs": []}
    se = {"head": [], "torso": [], "legs": []}
    for z in np.arange(0.02, Hm - 0.01, 0.01):
        reg = region_of(z, LF)
        fe[reg].append(abs(front_centre_width(rf, z) - front_centre_width(fm, z)))
        b0, f0 = side_edges(rs, z); b1, f1 = side_edges(sm, z)
        se[reg].append(0.5 * (abs(b0 - b1) + abs(f0 - f1)))
    ra = {round(p[0], 3): p for p in arm_samples(rf, LF["armpit"] - 0.03, LF["fingertip"])}
    ma = {round(p[0], 3): p for p in arm_samples(fm, LF["armpit"] - 0.03, LF["fingertip"] - 0.05)}
    ae = []
    for z, p in ra.items():
        q = ma.get(z)
        if q is None:
            ae.append(p[2])
        else:
            ae.append(0.5 * (abs((p[1] + p[2] / 2) - (q[1] + q[2] / 2)) + abs((p[1] - p[2] / 2) - (q[1] - q[2] / 2))))
    out["front"]["profile_err"] = {k: stats(v) for k, v in fe.items()}
    out["front"]["profile_err"]["arms"] = stats(ae)
    out["side"]["profile_err"] = {k: stats(v) for k, v in se.items()}
    # landmarks with the same detectors as the refs
    lm = {}
    try:
        slm, _, _ = RM.side_analysis(sm, Hm)
        flm, _, extra, _, _ = RM.front_analysis(fm, Hm, slm["chin"], slm["ankle"])
        for k, v in meas["front"]["landmarks"].items():
            if k in flm:
                lm[f"front_{k}"] = round((flm[k] - v) * 100, 2)
        for k, v in meas["side"]["landmarks"].items():
            if k in slm:
                lm[f"side_{k}"] = round((slm[k] - v) * 100, 2)
        out["arm_angle_err_deg"] = round(extra["arm_angle_deg"] - meas["front"]["arm_angle_deg"], 2)
        out["model_arm_angle_deg"] = round(extra["arm_angle_deg"], 2)
    except Exception as e:  # detector failed on the model shape
        out["landmark_error"] = repr(e)
    out["landmark_err_cm"] = lm
    out["max_landmark_err_cm"] = max((abs(v) for v in lm.values()), default=None)
    os.makedirs(out_dir, exist_ok=True)
    a = overlay(rf, fm, f"{sex} front IoU {out['front']['iou']:.3f}")
    b = overlay(rs, sm, f"{sex} side IoU {out['side']['iou']:.3f}")
    sheet = Image.new("RGB", (a.width + b.width, a.height), "white")
    sheet.paste(a, (0, 0)); sheet.paste(b, (a.width, 0))
    sheet.save(os.path.join(out_dir, f"{sex}_overlay{tag}.png"))
    return out
