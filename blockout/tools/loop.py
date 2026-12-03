"""One iteration of the blockout loop for both bodies:
derive params (+corrections) -> Forma build (body, head) -> assemble GLB/OBJ -> silhouettes ->
compare -> previews/iter_NN/ -> update corrections from the measured error.

Usage: .venv/bin/python tools/loop.py <iter_no> [--no-update] [--final]
Corrections live in forma/corrections_<sex>.json (the only thing the loop changes).
"""
import json
import os
import shutil
import subprocess
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import derive_params as DP  # noqa: E402
from assemble import assemble  # noqa: E402
from bridge import check as skin_check, join as skin_join, write as skin_write  # noqa: E402
from compare import compare  # noqa: E402
from masklib import arm_samples, front_centre_width, leg_stats, side_edges  # noqa: E402
from render_silhouette import silhouettes  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DAMP = 0.7


def run(cmd):
    r = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(r.stderr + r.stdout)
    return r.stdout


def clamp(v, lo, hi):
    return max(lo, min(hi, v))


def update(sex, corr, P, fm, sm, rf, rs):
    """Move each ring's parameters toward the ref, using the measured silhouettes."""
    R = P["rings"]

    def mul(name, key, ratio):
        c = corr.setdefault(name, {})
        c[key] = clamp(c.get(key, 1.0) * clamp(ratio, 0.85, 1.18) ** DAMP, 0.5, 2.0)

    def add(name, key, d):
        c = corr.setdefault(name, {})
        c[key] = c.get(key, 0.0) + DAMP * clamp(d, -0.03, 0.03)

    def side_fix(name, z):
        b0, f0 = side_edges(rs, z); b1, f1 = side_edges(sm, z)
        if f1 - b1 > 0.005:
            mul(name, "b", (f0 - b0) / (f1 - b1))
            add(name, "y", -0.5 * ((f0 + b0) - (f1 + b1)))

    for name, v in R.items():
        if "z" not in v:
            continue
        z = v["z"]
        if name[0] in "PC" and name not in ("P0", "C4", "C5", "C6"):
            w0, w1 = front_centre_width(rf, z), front_centre_width(fm, z)
            # skip rows where the model arm is still merged with the torso (width would include the arm)
            if w1 > 0.01 and w0 > 0.01 and w1 < 1.3 * w0:
                mul(name, "a", w0 / w1)
            side_fix(name, z)
        elif name in ("C4", "C5", "C6", "N0", "N1"):
            side_fix(name, z)
            if name in ("N0", "N1"):
                mul(name, "a", front_centre_width(rf, z) / max(front_centre_width(fm, z), 1e-3))
        elif name.startswith(("UL", "LL")) and name not in ("LL6",):
            a0, x0 = leg_stats(rf, z); a1, x1 = leg_stats(fm, z)
            if a1 > 0.005 and a0 > 0.005:
                mul(name, "a", a0 / a1)
                add(name, "x", x0 - x1)
            side_fix(name, z)
        elif name in ("F1", "F2"):
            side_fix(name, z)
        elif name.startswith("D") and name not in ("D0", "D8"):
            cap = P.get("head_cap")
            side_fix(name, z)
    # arms: refit the centre line on both masks; correct angle and joint x, and the ring widths
    A = P["arm"]
    meas = json.load(open(os.path.join(ROOT, "refs", "measurements.json")))[sex]["front"]["landmarks"]
    zt, zb = meas["armpit"] - 0.03, meas["wrist"] + 0.02
    pr, pm = arm_samples(rf, zt, zb), arm_samples(fm, zt, zb)
    if len(pm) > 10:
        kr, xr = np.polyfit([p[0] for p in pr], [p[1] for p in pr], 1)
        km, xm = np.polyfit([p[0] for p in pm], [p[1] for p in pm], 1)
        d_rot = np.degrees(np.arctan(-kr) - np.arctan(-km))
        c = corr.setdefault("arm", {})
        c["rot"] = c.get("rot", 0.0) + DAMP * clamp(d_rot, -4, 4)
        zj = A["z"]
        c["x"] = c.get("x", 0.0) + DAMP * clamp((xr + kr * zj) - (xm + km * zj), -0.03, 0.03)
        # shoulder (deltoid) width: half the full outline width just below the shoulder line
        def half_extent(m, z):
            from ref_measure import row_of_z, x_of_col
            cols = np.flatnonzero(m[row_of_z(z)])
            return 0.5 * (x_of_col(cols[-1]) - x_of_col(cols[0])) if len(cols) else 0.0
        zs = meas["shoulder"] - 0.04
        er, em = half_extent(rf, zs), half_extent(fm, zs)
        # deltoid: outline half-width at the height of the first arm ring (UA0) drives its size
        zu = A["z"] - R["UA0"]["s"] * np.cos(np.radians(A["rot"]))
        er, em = half_extent(rf, zu), half_extent(fm, zu)
        if em > 0.01:
            c["top"] = clamp(c.get("top", 1.0) * clamp((er - A["x"]) / max(em - A["x"], 0.01), 0.9, 1.1) ** DAMP, 0.6, 1.4)
        # shoulder slope: outline half-width just under the shoulder line drives the chest socket rings
        z2 = meas["shoulder"] - 0.03
        e2r, e2m = half_extent(rf, z2), half_extent(fm, z2)
        if e2m > 0.01:
            c["sock"] = clamp(c.get("sock", 1.0) * clamp(e2r / e2m, 0.9, 1.1) ** DAMP, 0.7, 1.4)
        # armpit gap: if the model's arm meets the torso lower than the ref, slim the top of the upper arm
        from ref_measure import side_analysis, front_analysis
        try:
            Hm = json.load(open(os.path.join(ROOT, "refs", "measurements.json")))[sex]["height"]
            sl = side_analysis(sm, Hm)[0]
            fl = front_analysis(fm, Hm, sl["chin"], sl["ankle"])[0]
            d_ap = fl["armpit"] - meas["armpit"]
            c["top2"] = clamp(c.get("top2", 1.0) * (1 - DAMP * clamp(-d_ap, -0.05, 0.1)), 0.6, 1.3)
        except Exception:
            pass
        cos_t = np.cos(np.radians(A["rot"]))
        # one shared width factor per arm segment (rings near the elbow are too close and tilted to
        # correct one by one: their outline rows overlap and per-ring factors oscillated in run 2)
        for seg in ("UA", "FA"):
            rat = []
            for name, v in R.items():
                if "s" in v and name.startswith(seg) and name not in ("UA0", "UA1"):
                    z = A["z"] - v["s"] * cos_t
                    r = min(pr, key=lambda p: abs(p[0] - z)); m = min(pm, key=lambda p: abs(p[0] - z))
                    if abs(r[0] - z) < 0.01 and abs(m[0] - z) < 0.01 and m[2] > 0.005:
                        rat.append(r[2] / m[2])
            if rat:
                f = float(np.median(rat))
                for name, v in R.items():
                    if "s" in v and name.startswith(seg) and name not in ("UA0", "UA1"):
                        mul(name, "a", f)
                        mul(name, "b", f)
    return corr


def iteration(n, do_update=True, final=False):
    out = os.path.join(ROOT, "previews", "final" if final else f"iter_{n:02d}")
    os.makedirs(out, exist_ok=True)
    allm = {}
    for sex in ("male", "female"):
        cpath = os.path.join(ROOT, "forma", f"corrections_{sex}.json")
        corr = json.load(open(cpath)) if os.path.exists(cpath) else {}
        P = DP.derive(sex, corr)
        pfile = os.path.join(ROOT, "forma", f"params_{sex}.forma")
        DP.write_params(sex, P, pfile)
        b = os.path.join(ROOT, "build", sex)
        shutil.rmtree(b, ignore_errors=True)
        run(["node", "tools/build.mjs", pfile, "forma/body.forma", f"build/{sex}/body"])
        run(["node", "tools/build.mjs", pfile, "forma/head.forma", f"build/{sex}/head"])
        os.makedirs(os.path.join(ROOT, "export"), exist_ok=True)
        assemble(os.path.join(b, "body", "parts"), os.path.join(ROOT, "export", f"{sex}_body_pieces"))
        V, Fc, _ = skin_join(os.path.join(b, "body", "parts"))
        sb, _ = skin_check(V, Fc)
        skin_write(V, Fc, os.path.join(ROOT, "export", f"{sex}_body"))
        sh = assemble(os.path.join(b, "head", "parts"), os.path.join(ROOT, "export", f"{sex}_head"))
        ev = {}
        for part in ("body", "head"):
            ev.update(json.load(open(os.path.join(b, part, "eval.json")))["parts"])
        run(["node", "tools/preview.mjs", pfile, "forma/body.forma", "forma/head.forma", os.path.join(out, f"{sex}_forma_4view.png")])
        fm, sm = silhouettes([os.path.join(ROOT, "export", f"{sex}_body.glb"), os.path.join(ROOT, "export", f"{sex}_head.glb")])
        met = compare(sex, fm, sm, out)
        met["skin_check"] = sb
        met["mesh"] = {"body": {k: sb[k] for k in ("verts", "faces", "tris", "quads", "ngons", "quad_ratio")},
                       "head": {k: sh[k] for k in ("verts", "faces", "tris", "quads", "ngons", "quad_ratio")}}
        met["forma_eval"] = {"parts": len(ev), "all_watertight": all(v["watertight"] for v in ev.values()),
                             "non_manifold_edges": sum(v["non_manifold_edges"] for v in ev.values()),
                             "boundary_edges": sum(v["boundary_edges"] for v in ev.values()),
                             "per_part": ev}
        allm[sex] = met
        if do_update:
            from PIL import Image
            rf = np.array(Image.open(os.path.join(ROOT, "refs", "masks", f"{sex}_front.png"))) > 0
            rs = np.array(Image.open(os.path.join(ROOT, "refs", "masks", f"{sex}_side.png"))) > 0
            corr = update(sex, corr, P, fm, sm, rf, rs)
            json.dump(corr, open(cpath, "w"), indent=1)
    json.dump(allm, open(os.path.join(out, "metrics.json"), "w"), indent=1)
    for sex, m in allm.items():
        print(sex, "IoU F/S", round(m["front"]["iou"], 3), round(m["side"]["iou"], 3),
              "| front", {k: v and v["mean_cm"] for k, v in m["front"]["profile_err"].items()},
              "| side", {k: v and v["mean_cm"] for k, v in m["side"]["profile_err"].items()},
              "| maxLM", m["max_landmark_err_cm"], "| arm", m.get("arm_angle_err_deg"),
              "| tris", m["mesh"]["body"]["tris"], m["mesh"]["head"]["tris"], "| NM", m["forma_eval"]["non_manifold_edges"], "| skin", m["skin_check"]["watertight"], m["skin_check"]["non_manifold_edges"], m["skin_check"]["components"])
    return allm


if __name__ == "__main__":
    iteration(int(sys.argv[1]), do_update="--no-update" not in sys.argv, final="--final" in sys.argv)
