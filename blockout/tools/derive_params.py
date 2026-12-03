"""Derive Forma-Pipe parameters (forma/params_<sex>.forma) from refs/measurements.json + masks.

Usage: .venv/bin/python tools/derive_params.py <sex> [corrections.json]

corrections.json (written by the loop) holds per-ring multipliers / offsets:
  {"P3": {"a": 1.04, "b": 0.97, "x": 0.0, "y": 0.002}, "arm": {"rot": 1.5, "x": 0.004, "z": 0.0}, ...}
"""
import json
import math
import os
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from masklib import arm_samples, front_centre_width, leg_stats, side_edges  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def load(sex):
    m = json.load(open(os.path.join(ROOT, "refs", "measurements.json")))[sex]
    fm = np.array(Image.open(os.path.join(ROOT, "refs", "masks", f"{sex}_front.png"))) > 0
    sm = np.array(Image.open(os.path.join(ROOT, "refs", "masks", f"{sex}_side.png"))) > 0
    return m, fm, sm


def derive(sex, corr=None):
    corr = corr or {}
    m, fm, sm = load(sex)
    H = m["height"]
    F = m["front"]["landmarks"]
    S = m["side"]["landmarks"]
    Wd = m["front"]["widths"]
    top, chin, nb = F["top_of_head"], S["chin"], 0.5 * (F["neck_base"] + S["neck_base"])
    sh, ap, waist, hip, cr = F["shoulder"], F["armpit"], F["waist"], F["hip"], F["crotch"]
    knee, ank, wrist, tip = F["knee"], 0.5 * (F["ankle"] + S["ankle"]), F["wrist"], F["fingertip"]
    knee = 0.5 * (F["knee"] + S["knee"])

    def fw(z):  # front body width (arms excluded where separable)
        return front_centre_width(fm, z)

    def sd(z):  # side depth half and centre y (model y = -screen x)
        b, f = side_edges(sm, z)
        return 0.5 * (f - b), -0.5 * (f + b)

    rings = {}

    def put(R, z, a, b, y, x=0.0):
        c = corr.get(R, {})
        rings[R] = dict(z=z + c.get("z", 0.0), a=a * c.get("a", 1.0), b=b * c.get("b", 1.0),
                        y=y + c.get("y", 0.0), x=x + c.get("x", 0.0))

    def torso(R, z, wscale=1.0, dscale=1.0, zw=None, zd=None):
        b, y = sd(zd if zd is not None else z)
        put(R, z, 0.5 * fw(zw if zw is not None else z) * wscale, b * dscale, y)

    # pelvis (bottom -> top)
    torso("P0", cr - 0.005, 0.45, 0.7, zw=cr + 0.01, zd=cr + 0.01)
    torso("P1", cr + 0.01)
    torso("P2", 0.5 * (cr + hip))
    torso("P3", hip)
    torso("P4", 0.5 * (hip + waist))
    torso("P5", waist + 0.02)
    # chest (bottom -> top); above the armpit the front outline includes the deltoids
    torso("C0", waist - 0.02)
    torso("C1", waist)
    torso("C2", 0.5 * (waist + ap))
    torso("C3", ap, zw=ap - 0.015)
    w_ap = fw(ap)
    # shoulder joint x (same fit as the arm block below): the upper chest runs in under the deltoid
    # so no notch opens between the trapezius and the top of the arm
    _p = arm_samples(fm, ap - 0.03, wrist + 0.02)
    _k, _x0 = np.polyfit([q[0] for q in _p], [q[1] for q in _p], 1)
    _c = corr.get("arm", {})
    xj0 = _x0 + _k * (ap + 0.45 * (sh - ap) + _c.get("z", 0.0)) + _c.get("x", 0.0)
    b, y = sd(ap + 0.4 * (sh - ap))
    put("C4", ap + 0.4 * (sh - ap), max(0.5 * w_ap * 1.02, 1.05 * xj0), b, y)
    b, y = sd(sh)
    put("C5", sh - 0.01, max(0.5 * fw(sh - 0.015) * 0.95, 1.0 * xj0), b * 0.85, y)
    b, y = sd(nb)
    put("C6", nb, 0.5 * fw(nb) * 1.25, b * 1.1, y)
    put("C7", nb + 0.02, 0.5 * fw(nb) * 0.95, b * 0.95, y)
    # neck
    for R, z, zq, k in (("N0", nb - 0.04, nb, 1.1), ("N1", nb, nb, 1.0), ("N2", 0.5 * (nb + chin), 0.5 * (nb + chin), 1.0),
                        ("N3", chin + 0.02, chin - 0.005, 1.0)):
        b, y = sd(zq)
        put(R, z, 0.5 * fw(zq) * k, b * k, y)

    # legs (top -> bottom). x centre / width from the front leg runs, depth from the side.
    def leg(R, z, zf=None, zs=None, k=1.0):
        hw, cx = leg_stats(fm, zf if zf is not None else z)
        b, y = sd(zs if zs is not None else z)
        put(R, z, hw * k, b * k, y, cx)

    leg("UL0", cr + 0.07, zf=cr - 0.01, zs=cr - 0.01, k=0.95)
    leg("UL1", cr - 0.01)
    leg("UL2", cr - 0.10)
    leg("UL3", 0.5 * (cr + knee))
    leg("UL4", knee + 0.07)
    leg("UL5", knee + 0.03)
    leg("UL6", knee)
    leg("UL7", knee - 0.025)
    calf_z = max(np.arange(ank + 0.1, knee - 0.06, 0.01), key=lambda z: leg_stats(fm, z)[0])
    leg("LL0", knee + 0.025)
    leg("LL1", knee)
    leg("LL2", knee - 0.03)
    leg("LL3", float(calf_z))
    leg("LL4", 0.5 * (calf_z + ank))
    leg("LL5", ank + 0.06)
    leg("LL6", ank + 0.03)
    leg("LL7", ank)
    leg("LL8", ank - 0.02, zf=ank, zs=ank, k=0.95)
    # foot: footprint ellipse (half-width a in X, half-length b in Y)
    for R, z, zm in (("F0", 0.0, 0.012), ("F1", 0.025, 0.025), ("F2", 0.6 * ank, 0.6 * ank), ("F3", ank + 0.01, ank)):
        hw, cx = leg_stats(fm, zm)
        b, y = sd(zm)
        put(R, z, hw, b, y, cx)

    # arms: centre line fit from the front outline (average of left and right, mirrored)
    pts = arm_samples(fm, ap - 0.03, wrist + 0.02)  # list of (z, |x| centre, horizontal width)
    zs = np.array([p[0] for p in pts]); xs = np.array([p[1] for p in pts])
    k, x0 = np.polyfit(zs, xs, 1)
    theta = math.atan(-k)
    c = corr.get("arm", {})
    theta_deg = math.degrees(theta) + c.get("rot", 0.0)
    zj = ap + 0.45 * (sh - ap) + c.get("z", 0.0)
    xj = x0 + k * zj + c.get("x", 0.0)
    cos_t = math.cos(theta)
    s_w = (zj - wrist) / cos_t
    s_tip = (zj - tip) / cos_t
    s_e = 0.53 * s_w
    r_top = max(0.5 * Wd["shoulder"] - xj, 0.03) * c.get("top", 1.0)

    def arm_w(s):  # half-width perpendicular to the arm at arm distance s
        z = zj - s * cos_t
        best = min(pts, key=lambda p: abs(p[0] - z)) if z >= pts[-1][0] else None
        if best is None:
            sm_ = arm_samples(fm, z + 0.005, z - 0.005)
            if not sm_:
                return 0.01
            best = sm_[0]
        return 0.5 * best[2] * cos_t

    def arm(R, s, a, bk=0.95):
        put(R, 0.0, a, a * bk, 0.0)
        rings[R]["s"] = s
        del rings[R]["z"]

    arm("UA0", -0.035, 0.7 * r_top, 0.9)
    arm("UA1", 0.0, r_top, 0.9)
    arm("UA2", 0.07, 0.5 * (r_top + arm_w(0.12)) * c.get("top2", 1.0))
    arm("UA3", 0.5 * s_e, arm_w(0.5 * s_e))
    arm("UA4", s_e - 0.04, arm_w(s_e - 0.04))
    arm("UA5", s_e, arm_w(s_e))
    arm("UA6", s_e + 0.03, arm_w(s_e) * 0.95)
    s_fm = s_e + 0.3 * (s_w - s_e)
    arm("FA0", s_e - 0.03, arm_w(s_e) * 0.95)
    arm("FA1", s_e, arm_w(s_e))
    arm("FA2", s_e + 0.04, arm_w(s_e + 0.04))
    arm("FA3", s_fm, arm_w(s_fm), 0.85)
    arm("FA4", s_w - 0.05, arm_w(s_w - 0.05), 0.8)
    arm("FA5", s_w, arm_w(s_w), 0.75)
    arm("FA6", s_w + 0.015, arm_w(s_w) * 0.95, 0.75)
    # hand: its own axis from the wrist (the ref hands hang closer to vertical than the arm)
    sb = arm_samples(fm, wrist, tip + 0.005)
    kh, xh0 = np.polyfit([p[0] for p in sb], [p[1] for p in sb], 1)
    ch = corr.get("hand", {})
    hand_deg = math.degrees(math.atan(-kh)) + ch.get("rot", 0.0)
    cos_h = math.cos(math.radians(hand_deg))
    sin_t = math.sin(theta)
    wx, wz = xj + s_w * sin_t, zj - s_w * cos_t  # wrist centre (front plane)
    hl = (wz - tip) / cos_h + ch.get("len", 0.0)
    hd = 0.045 * H / 1.80  # half hand width across the palm (Y): not visible in the front ref

    def hand_w(u):
        z = wz - u * cos_h
        p = min(sb, key=lambda p: abs(p[0] - z))
        return 0.5 * p[2] * cos_h

    for R, u in (("H0", -0.015), ("H1", 0.0), ("H2", 0.025), ("H3", 0.45 * hl), ("H4", 0.8 * hl), ("H5", hl - 0.004)):
        a = hand_w(max(min(u, hl - 0.02), 0.0))
        if R == "H5":
            a = 0.6 * hand_w(0.8 * hl)
        b = {"H0": 0.8, "H1": 0.85, "H2": 1.0, "H3": 1.0, "H4": 0.9, "H5": 0.7}[R] * hd
        put(R, 0.0, a, b, 0.0)
        rings[R]["s"] = u
        del rings[R]["z"]
    _, arm_y = sd(ap)
    arm_y += c.get("y", 0.0)

    # head: front widths capped at the skull width so the ears stay separate blocks
    hh = top - chin
    cap = max(fw(z) for z in np.arange(top - 0.08, top - 0.03, 0.005))
    for R, t, k in (("D0", -0.005, 0.0), ("D1", 0.02, 0.0), ("D2", 0.25, 0.0), ("D3", 0.45, 0.0), ("D4", 0.6, 0.0),
                    ("D5", 0.75, 0.0), ("D6", 0.87, 0.0), ("D7", 0.95, 0.0), ("D8", 0.995, 0.0)):
        z = chin + t * hh
        zq = min(max(z, chin + 0.005), top - 0.004)
        b, y = sd(zq)
        a = 0.5 * min(fw(zq), cap)
        if R == "D0":
            a, b = 0.35 * a, 0.5 * b
            y = sd(chin + 0.01)[1] - 0.25 * b
        put(R, z, a, b, y)
    ear_rows = [z for z in np.arange(chin, top, 0.005) if fw(z) > cap + 0.015]
    ear = dict(z=float(np.mean(ear_rows)), h=float(ear_rows[-1] - ear_rows[0] + 0.01),
               x=float(0.5 * max(fw(z) for z in ear_rows) - 0.012), t=0.024, w=0.05 * H / 1.80,
               y=float(sd(np.mean(ear_rows))[1] + 0.12 * sd(np.mean(ear_rows))[0]))
    return dict(rings=rings, arm=dict(x=xj, y=arm_y, z=zj, rot=theta_deg, s_w=s_w, s_e=s_e, s_tip=s_tip),
                hand=dict(x=wx, y=arm_y, z=wz, rot=hand_deg, len=hl),
                ear=ear, landmarks=dict(knee=knee, ankle=ank, chin=chin, neck_base=nb))


def write_params(sex, P, path):
    L = [f"# Parameters for {sex}. Generated by tools/derive_params.py from refs/measurements.json (+ loop corrections)."]
    for R, v in P["rings"].items():
        for k in ("z", "s", "a", "b", "x", "y"):
            if k in v:
                L.append(f"{R}_{k} = {v[k]:.5f}")
    a = P["arm"]
    # rot about Y: negative angle swings the arm (built down -Z) out to +X
    L.append(f"arm_rot = {-a['rot']:.4f}")
    L.append(f"arm_x = {a['x']:.5f}\narm_y = {a['y']:.5f}\narm_z = {a['z']:.5f}")
    h = P["hand"]
    L.append(f"hand_rot = {-h['rot']:.4f}\nhand_x = {h['x']:.5f}\nhand_y = {h['y']:.5f}\nhand_z = {h['z']:.5f}")
    e = P["ear"]
    for k in ("x", "y", "z", "h", "w", "t"):
        L.append(f"ear_{k} = {e[k]:.5f}")
    open(path, "w").write("\n".join(L) + "\n")


if __name__ == "__main__":
    sex = sys.argv[1]
    corr = json.load(open(sys.argv[2])) if len(sys.argv) > 2 and os.path.exists(sys.argv[2]) else {}
    P = derive(sex, corr)
    write_params(sex, P, os.path.join(ROOT, "forma", f"params_{sex}.forma"))
    json.dump(P, open(os.path.join(ROOT, "forma", f"params_{sex}.json"), "w"), indent=1)
    print("arm", {k: round(v, 3) for k, v in P["arm"].items()})
