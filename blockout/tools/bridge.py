"""Join the per-segment Forma lofts into closed quad skins by bridging edge loops.

Forma (0.4.2) has no bridge/weld/fill operation, so this runs on the exported part OBJs.
Every Forma loft is ring-major: vertex k*n+i is point i of ring k (rings in rising z).

Body joins (each bridge = one band of quads across the gap left at the joint):
  pelvis top -> chest bottom, chest top -> neck bottom                     (12 -> 12)
  pelvis bottom ring split by crotch vertices into two 8-loops -> upper legs (8 -> 8),
      with one extra smoothed edge loop (Hermite curve) so the crotch is round, not flat
  upper leg -> lower leg -> foot (ankle ring)                                (8 -> 8)
  chest shoulder socket (4 quads removed at +-30 deg, rings C3-C5) -> upper arm (8 -> 8)
  upper arm -> forearm -> hand                                               (8 -> 8)
Head: ears are extruded in 2 steps from the head quad nearest the Forma ear box (root at box size, outer ring
smaller and tilted back). Hands: a 2-segment thumb is extruded from the front-inner quad between rings H1 and H2.
Full skin: neck top ring (under the jaw) -> head bottom ring D0.
Open ends (foot soles, hand tips, top of head, and the neck / head ends of the separate
body / head meshes) are filled with quads ("ladder" fill), so there are no n-gons.

Usage: .venv/bin/python tools/bridge.py <bodyPartsDir> <headPartsDir> <out_prefix>
       -> <out_prefix>_{body,head,full}.obj/.glb + stats JSON
"""
import json
import os
import sys
from collections import defaultdict, deque

import numpy as np
import trimesh

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from assemble import read_obj  # noqa: E402

N = {"pelvis": 12, "chest": 12, "neck": 12, "head": 12}


class Part:
    def __init__(self, name, V, F, off):
        self.name, self.V, self.F, self.off = name, V, F, off
        self.n = N.get(name, 8)
        assert len(V) % self.n == 0, (name, len(V))
        self.nr = len(V) // self.n
        zs = [V[k * self.n:(k + 1) * self.n, 2].mean() for k in range(self.nr)]
        assert all(np.diff(zs) > 0) or all(np.diff(zs) < 0), f"{name}: rings not ordered in z"
        self.order = list(range(self.nr)) if zs[0] < zs[-1] else list(range(self.nr))[::-1]  # bottom -> top

    def ring(self, k):
        """global vertex ids of ring k (counted bottom -> top)"""
        r = self.order[k if k >= 0 else self.nr + k]
        return [self.off + r * self.n + i for i in range(self.n)]

    def angle_index(self, k, deg):
        """global id of the ring-k vertex nearest to angle deg (0 = +X, 90 = +Y) around the ring centre"""
        ids = self.ring(k)
        P = self.V[[i - self.off for i in ids]]
        c = P.mean(0)
        rx = np.ptp(P[:, 0]) / 2 or 1; ry = np.ptp(P[:, 1]) / 2 or 1
        ang = np.degrees(np.arctan2((P[:, 1] - c[1]) / ry, (P[:, 0] - c[0]) / rx)) % 360
        d = np.abs((ang - deg % 360 + 180) % 360 - 180)
        return ids[int(np.argmin(d))]

    def body_faces(self):
        """loft faces without the two end caps (global ids)"""
        return [[i + self.off for i in f] for f in self.F if not (len(f) == self.n and len(f) > 4)]


def load(parts_dir, off=0):
    parts, Vs = {}, []
    for fn in sorted(os.listdir(parts_dir)):
        if not fn.endswith(".obj"):
            continue
        name = fn[2:-4]
        V, F = read_obj(os.path.join(parts_dir, fn))
        if name.startswith("ear"):
            parts[name] = V  # ear boxes: only their size and position are used
            continue
        key = name.rsplit("_", 1)[0] if name.endswith(("_l", "_r")) else name
        parts[name] = Part(key, V, F, off)
        Vs.append(V)
        off += len(V)
    return parts, np.concatenate(Vs)


def best_match(VA, VB):
    """cyclic shift + direction mapping loop A onto loop B with the least squared distance (shape-normalised)."""
    def norm(P):
        P = P - P.mean(0)
        return P / (np.sqrt((P ** 2).sum(1).mean()) or 1)
    A, B = norm(VA), norm(VB)
    k = len(A)
    best = None
    for d in (1, -1):
        for s in range(k):
            idx = [(s + d * i) % k for i in range(k)]
            cost = ((A - B[idx]) ** 2).sum()
            if best is None or cost < best[0]:
                best = (cost, idx)
    return best[1]


def bridge(V, faces, la, lb, cuts=0, ta=None, tb=None):
    """quad band(s) between loops la and lb. With cuts > 0, inner loops follow a cubic Hermite curve
    with end tangents ta (leaving la) and tb (arriving at lb, per matched vertex). Returns the new V."""
    m = best_match(V[la], V[lb])
    lb = [lb[j] for j in m]
    loops = [list(la)]
    if cuts:
        A, B = V[la], V[lb]
        L = np.linalg.norm(B - A, axis=1, keepdims=True)
        TA = ta if ta is not None else B - A
        TB = tb if tb is not None else B - A
        TA = TA / np.maximum(np.linalg.norm(TA, axis=1, keepdims=True), 1e-9) * L
        TB = TB / np.maximum(np.linalg.norm(TB, axis=1, keepdims=True), 1e-9) * L
        for c in range(1, cuts + 1):
            t = c / (cuts + 1)
            h00, h10, h01, h11 = 2 * t**3 - 3 * t**2 + 1, t**3 - 2 * t**2 + t, -2 * t**3 + 3 * t**2, t**3 - t**2
            P = h00 * A + h10 * TA + h01 * B + h11 * TB
            loops.append(list(range(len(V), len(V) + len(P))))
            V = np.concatenate([V, P])
    loops.append(lb)
    k = len(la)
    for a, b in zip(loops, loops[1:]):
        for i in range(k):
            j = (i + 1) % k
            faces.append([a[i], a[j], b[j], b[i]])
    return V


def ladder_fill(V, faces, loop):
    """close an even loop with quads: a strip of rungs across its long axis (no n-gon, no centre pole)."""
    n = len(loop)
    assert n % 2 == 0 and n >= 4
    P = V[loop] - V[loop].mean(0)
    axis = np.linalg.svd(P, full_matrices=False)[2][0]
    s = int(np.argmax(P @ axis))
    r = lambda i: loop[(s + i) % n]  # noqa: E731
    faces.append([r(0), r(1), r(2), r(-1)])
    for k in range(2, n // 2):
        faces.append([r(-k + 1), r(k), r(k + 1), r(-k)])


def extrude(V, faces, fi, rings):
    """replace quad faces[fi] with a tube through the given rings (each 4 points, same corner order),
    capped by the last ring. Returns the new V."""
    f = faces.pop(fi)
    prev = list(f)
    for R in rings:
        o = list(range(len(V), len(V) + 4))
        V = np.concatenate([V, np.asarray(R, float)])
        for i in range(4):
            j = (i + 1) % 4
            faces.append([prev[i], prev[j], o[j], o[i]])
        prev = o
    faces.append(prev)
    return V


def face_index(faces, verts):
    vs = set(verts)
    return next(i for i, f in enumerate(faces) if set(f) == vs)


def extrude_ear(V, faces, ear_box, head_ids):
    """replace the head quad nearest the Forma ear box with a 2-step ear: a root ring the size of the
    box, then a smaller outer ring tilted back and up (the ear leans back from the head)."""
    lo, hi = ear_box.min(0), ear_box.max(0)
    c = 0.5 * (lo + hi)
    side = np.sign(c[0])
    hs = set(head_ids)
    cand = [fi for fi, f in enumerate(faces) if len(f) == 4 and set(f) <= hs and np.all(np.sign(V[f, 0]) == side)]
    inner_x, outer_x = (lo[0], hi[0]) if side > 0 else (hi[0], lo[0])
    fi = min(cand, key=lambda i: np.linalg.norm(V[faces[i]].mean(0) - np.array([inner_x, c[1], c[2]])))
    Q = V[faces[fi]]
    qc = Q.mean(0)
    sy, sz = np.sign(Q[:, 1] - qc[1]), np.sign(Q[:, 2] - qc[2])
    w, h = hi[1] - lo[1], hi[2] - lo[2]

    def ring(x, cy, cz, hw, hh):
        return np.stack([np.full(4, x), cy + sy * hw, cz + sz * hh], 1)
    r1 = ring(inner_x + 0.45 * (outer_x - inner_x), c[1] + 0.05 * w, c[2], 0.5 * w, 0.5 * h)
    r2 = ring(outer_x, c[1] + 0.2 * w, c[2] + 0.05 * h, 0.38 * w, 0.42 * h)
    return extrude(V, faces, fi, [r1, r2])


def add_thumb(V, faces, hand):
    """extrude a 2-segment thumb from the hand quad between rings H1 and H2 on the front-inner side.
    hand: the hand Part (rings bottom -> top = tip -> wrist). Thumb size scales with the hand length."""
    tip_c, wrist_c = V[hand.ring(0)].mean(0), V[hand.ring(-1)].mean(0)
    down = (tip_c - wrist_c) / np.linalg.norm(tip_c - wrist_c)
    side = np.sign(wrist_c[0])
    want = np.array([-0.6 * side, -1.0, 0.0]); want /= np.linalg.norm(want)
    a, b = hand.ring(-3), hand.ring(-2)  # H2, H1
    n = len(a)
    ctr = 0.5 * (V[a].mean(0) + V[b].mean(0))
    i = max(range(n), key=lambda i: np.dot(0.25 * (V[a[i]] + V[a[(i + 1) % n]] + V[b[i]] + V[b[(i + 1) % n]]) - ctr, want))
    quad = [a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]]
    fi = face_index(faces, quad)
    Q = V[quad]
    qc = Q.mean(0)
    out = qc - ctr; out /= np.linalg.norm(out)
    d = out + 1.1 * down; d /= np.linalg.norm(d)
    k = np.linalg.norm(tip_c - wrist_c) / 0.18
    r1 = qc + (Q - qc) * 0.8 + d * 0.028 * k
    r2 = qc + (Q - qc) * 0.55 + d * 0.055 * k + down * 0.01 * k
    return extrude(V, faces, fi, [r1, r2])


def body_faces(self):
        """loft faces without the two end caps (global ids)"""
        return [[i + self.off for i in f] for f in self.F if not (len(f) == self.n and len(f) > 4)]


def load(parts_dir, off=0):
    parts, Vs = {}, []
    for fn in sorted(os.listdir(parts_dir)):
        if not fn.endswith(".obj"):
            continue
        name = fn[2:-4]
        V, F = read_obj(os.path.join(parts_dir, fn))
        if name.startswith("ear"):
            parts[name] = V  # ear boxes: only their size and position are used
            continue
        key = name.rsplit("_", 1)[0] if name.endswith(("_l", "_r")) else name
        parts[name] = Part(key, V, F, off)
        Vs.append(V)
        off += len(V)
    return parts, np.concatenate(Vs)


def best_match(VA, VB):
    """cyclic shift + direction mapping loop A onto loop B with the least squared distance (shape-normalised)."""
    def norm(P):
        P = P - P.mean(0)
        return P / (np.sqrt((P ** 2).sum(1).mean()) or 1)
    A, B = norm(VA), norm(VB)
    k = len(A)
    best = None
    for d in (1, -1):
        for s in range(k):
            idx = [(s + d * i) % k for i in range(k)]
            cost = ((A - B[idx]) ** 2).sum()
            if best is None or cost < best[0]:
                best = (cost, idx)
    return best[1]


def bridge(V, faces, la, lb, cuts=0, ta=None, tb=None):
    """quad band(s) between loops la and lb. With cuts > 0, inner loops follow a cubic Hermite curve
    with end tangents ta (leaving la) and tb (arriving at lb, per matched vertex). Returns the new V."""
    m = best_match(V[la], V[lb])
    lb = [lb[j] for j in m]
    loops = [list(la)]
    if cuts:
        A, B = V[la], V[lb]
        L = np.linalg.norm(B - A, axis=1, keepdims=True)
        TA = ta if ta is not None else B - A
        TB = tb if tb is not None else B - A
        TA = TA / np.maximum(np.linalg.norm(TA, axis=1, keepdims=True), 1e-9) * L
        TB = TB / np.maximum(np.linalg.norm(TB, axis=1, keepdims=True), 1e-9) * L
        for c in range(1, cuts + 1):
            t = c / (cuts + 1)
            h00, h10, h01, h11 = 2 * t**3 - 3 * t**2 + 1, t**3 - 2 * t**2 + t, -2 * t**3 + 3 * t**2, t**3 - t**2
            P = h00 * A + h10 * TA + h01 * B + h11 * TB
            loops.append(list(range(len(V), len(V) + len(P))))
            V = np.concatenate([V, P])
    loops.append(lb)
    k = len(la)
    for a, b in zip(loops, loops[1:]):
        for i in range(k):
            j = (i + 1) % k
            faces.append([a[i], a[j], b[j], b[i]])
    return V


def ladder_fill(V, faces, loop):
    """close an even loop with quads: a strip of rungs across its long axis (no n-gon, no centre pole)."""
    n = len(loop)
    assert n % 2 == 0 and n >= 4
    P = V[loop] - V[loop].mean(0)
    axis = np.linalg.svd(P, full_matrices=False)[2][0]
    s = int(np.argmax(P @ axis))
    r = lambda i: loop[(s + i) % n]  # noqa: E731
    faces.append([r(0), r(1), r(2), r(-1)])
    for k in range(2, n // 2):
        faces.append([r(-k + 1), r(k), r(k + 1), r(-k)])


def extrude_ear(V, faces, ear_box, head_ids):
    """replace the head quad nearest the Forma ear box with a block of the box's size."""
    lo, hi = ear_box.min(0), ear_box.max(0)
    c = 0.5 * (lo + hi)
    side = np.sign(c[0])
    hs = set(head_ids)
    cand = [fi for fi, f in enumerate(faces) if len(f) == 4 and set(f) <= hs and np.all(np.sign(V[f, 0]) == side)]
    fi = min(cand, key=lambda i: np.linalg.norm(V[faces[i]].mean(0) - np.array([lo[0] if side > 0 else hi[0], c[1], c[2]])))
    f = faces.pop(fi)
    Q = V[f]
    qc = Q.mean(0)
    # outer face: same corner order, centred on the box, sized to the box (y, z), at the box's outer x
    half = np.array([0, 0.5 * (hi[1] - lo[1]), 0.5 * (hi[2] - lo[2])])
    xo = hi[0] if side > 0 else lo[0]
    out = [[xo, c[1] + np.sign(q[1] - qc[1]) * half[1], c[2] + np.sign(q[2] - qc[2]) * half[2]] for q in Q]
    base = len(V)
    V = np.concatenate([V, np.array(out)])
    o = list(range(base, base + 4))
    for i in range(4):
        j = (i + 1) % 4
        faces.append([f[i], f[j], o[j], o[i]])
    faces.append(o)
    return V


def body_faces(parts_dir):
    """bridged body. Returns V, faces, neck_top_loop (left open)."""
    parts, V = load(parts_dir)
    faces = [f for p in parts.values() for f in p.body_faces()]

    # chest shoulder sockets: remove the 4 quads between rings C3-C5 around +-x, bridge the arm into the hole
    ch = parts["chest"]
    for side, base in (("l", 0), ("r", 180)):
        hole = {(r, d): ch.angle_index(r, base + d) for r in (3, 4, 5) for d in (-30, 0, 30)}
        hs = set(hole.values())
        faces = [f for f in faces if not (len(f) == 4 and set(f) <= hs)]
        loop = [hole[(3, -30)], hole[(3, 0)], hole[(3, 30)], hole[(4, 30)], hole[(5, 30)], hole[(5, 0)], hole[(5, -30)], hole[(4, -30)]]
        V = bridge(V, faces, loop, parts[f"upperarm_{side}"].ring(-1))

    # crotch: two centre vertices (front-low, back-low) split the pelvis bottom ring into two 8-loops;
    # the band to each thigh gets one extra edge loop on a smooth curve
    pv = parts["pelvis"]
    back, front = pv.angle_index(0, 90), pv.angle_index(0, 270)
    ul = parts["upperleg_l"]
    drop = 0.35 * (V[ul.ring(-1)][:, 2].mean() - V[pv.ring(0)][:, 2].mean())  # negative: below the ring
    mid = 0.5 * (V[back] + V[front]) + np.array([0, 0, drop])
    mi = len(V)
    V = np.concatenate([V, mid[None]])
    ring_ang = {d: pv.angle_index(0, d) for d in range(0, 360, 30)}
    down = V[pv.ring(0)].mean(0) - V[pv.ring(1)].mean(0)
    for s, angs in (("l", (270, 300, 330, 0, 30, 60, 90)), ("r", (90, 120, 150, 180, 210, 240, 270))):
        loop = [ring_ang[d] for d in angs] + [mi]
        # tangent leaving the pelvis: continue the pelvis side wall; at the crotch vertex: straight down
        ta = np.array([V[i] - V[pv.ring(1)[pv.ring(0).index(i)]] if i in pv.ring(0) else down for i in loop])
        leg = parts[f"upperleg_{s}"]
        top, nxt = leg.ring(-1), leg.ring(-2)
        m = best_match(V[loop], V[top])
        tb = np.array([V[top[j]] - V[nxt[j]] for j in m]) * -1  # arriving at the thigh: along the thigh, downward
        V = bridge(V, faces, loop, top, cuts=1, ta=ta, tb=tb)

    # straight chains
    V = bridge(V, faces, parts["pelvis"].ring(-1), parts["chest"].ring(0))
    V = bridge(V, faces, parts["chest"].ring(-1), parts["neck"].ring(0))
    for s in ("l", "r"):
        V = bridge(V, faces, parts[f"upperleg_{s}"].ring(0), parts[f"lowerleg_{s}"].ring(-1))
        V = bridge(V, faces, parts[f"lowerleg_{s}"].ring(0), parts[f"foot_{s}"].ring(-1))
        V = bridge(V, faces, parts[f"upperarm_{s}"].ring(0), parts[f"forearm_{s}"].ring(-1))
        V = bridge(V, faces, parts[f"forearm_{s}"].ring(0), parts[f"hand_{s}"].ring(-1))
        ladder_fill(V, faces, parts[f"foot_{s}"].ring(0))  # sole
        ladder_fill(V, faces, parts[f"hand_{s}"].ring(0))  # finger tips
        V = add_thumb(V, faces, parts[f"hand_{s}"])
    return V, faces, parts["neck"].ring(-1)


def head_faces(parts_dir, drop_d0=False):
    """head with extruded ears and a filled top. Returns V, faces, bottom loop (left open).
    drop_d0: leave out ring D0 (the small jaw cap ring), so the open loop is D1 (for the neck bridge)."""
    parts, V = load(parts_dir)
    hd = parts["head"]
    d0 = set(hd.ring(0))
    faces = hd.body_faces()
    if drop_d0:
        faces = [f for f in faces if not (set(f) & d0)]
    ladder_fill(V, faces, hd.ring(-1))
    for e in ("ear_l", "ear_r"):  # only if the head script still has ear boxes
        if e in parts:
            V = extrude_ear(V, faces, parts[e], [i for k in range(hd.nr) for i in hd.ring(k)])
    return V, faces, hd.ring(1 if drop_d0 else 0)


def compact(V, faces):
    used = sorted({i for f in faces for i in f})
    remap = {o: n for n, o in enumerate(used)}
    return V[used], [[remap[i] for i in f] for f in faces]


def skins(body_dir, head_dir):
    """-> {"body": (V, F), "head": (V, F), "full": (V, F)}; each closed, oriented, compacted."""
    out = {}
    Vb, Fb, neck = body_faces(body_dir)
    Fb2 = [list(f) for f in Fb]
    ladder_fill(Vb, Fb2, neck)
    out["body"] = compact(Vb, Fb2)
    Vh, Fh, bot = head_faces(head_dir)
    Fh2 = [list(f) for f in Fh]
    ladder_fill(Vh, Fh2, bot)
    out["head"] = compact(Vh, Fh2)
    Vh, Fh, d1 = head_faces(head_dir)
    o = len(Vb)
    V = np.concatenate([Vb, Vh])
    F = [list(f) for f in Fb] + [[i + o for i in f] for f in Fh]
    d1 = [i + o for i in d1]
    V = bridge(V, F, neck, d1)
    out["full"] = compact(V, F)
    for k, (V, F) in out.items():
        orient(F, V)
    return out


def orient(faces, V):
    """make winding consistent across shared edges, then outward (positive volume)."""
    emap = defaultdict(list)
    for fi, f in enumerate(faces):
        for i in range(len(f)):
            emap[frozenset((f[i], f[(i + 1) % len(f)]))].append(fi)
    seen = [False] * len(faces)
    for start in range(len(faces)):
        if seen[start]:
            continue
        seen[start] = True
        q = deque([start])
        while q:
            fi = q.popleft()
            f = faces[fi]
            for i in range(len(f)):
                u, v = f[i], f[(i + 1) % len(f)]
                for g in emap[frozenset((u, v))]:
                    if g == fi or seen[g]:
                        continue
                    h = faces[g]
                    # same direction u->v in the neighbour means inconsistent winding
                    if any(h[t] == u and h[(t + 1) % len(h)] == v for t in range(len(h))):
                        faces[g] = h[::-1]
                    seen[g] = True
                    q.append(g)
    vol = 0.0
    for f in faces:
        for i in range(1, len(f) - 1):
            vol += np.dot(V[f[0]], np.cross(V[f[i]], V[f[i + 1]])) / 6
    if vol < 0:
        faces[:] = [f[::-1] for f in faces]
    return abs(vol)


def check(V, faces):
    ec = defaultdict(int)
    for f in faces:
        for i in range(len(f)):
            ec[frozenset((f[i], f[(i + 1) % len(f)]))] += 1
    tris = [[f[0], f[i], f[i + 1]] for f in faces for i in range(1, len(f) - 1)]
    tm = trimesh.Trimesh(V, np.array(tris), process=False)
    return {
        "verts": len(V), "faces": len(faces), "tris": len(tris),
        "quads": sum(len(f) == 4 for f in faces), "ngons": sum(len(f) > 4 for f in faces),
        "triangles": sum(len(f) == 3 for f in faces),
        "quad_ratio": round(sum(len(f) == 4 for f in faces) / len(faces), 3),
        "boundary_edges": sum(1 for c in ec.values() if c == 1),
        "non_manifold_edges": sum(1 for c in ec.values() if c > 2),
        "watertight": bool(tm.is_watertight), "winding_consistent": bool(tm.is_winding_consistent),
        "components": int(len(tm.split(only_watertight=False))), "volume_m3": round(float(tm.volume), 5),
    }, tm


def write(V, faces, out_prefix, name="body"):
    lines = ["# Forma blockout, bridged into one skin by tools/bridge.py. Z up, metres, faces -Y.", f"o {name}"]
    lines += [f"v {x:.6f} {y:.6f} {z:.6f}" for x, y, z in V]
    lines += ["f " + " ".join(str(i + 1) for i in f) for f in faces]
    open(out_prefix + ".obj", "w").write("\n".join(lines) + "\n")
    tris = np.array([[f[0], f[i], f[i + 1]] for f in faces for i in range(1, len(f) - 1)])
    Vy = V[:, [0, 2, 1]] * np.array([1, 1, -1])  # Z up -> glTF Y up
    sc = trimesh.Scene()
    sc.add_geometry(trimesh.Trimesh(Vy, tris, process=False), node_name=name, geom_name=name)
    sc.export(out_prefix + ".glb", include_normals=False)


if __name__ == "__main__":
    res = skins(sys.argv[1], sys.argv[2])
    st = {}
    for k, (V, F) in res.items():
        st[k], _ = check(V, F)
        write(V, F, f"{sys.argv[3]}_{k}", k)
    print(json.dumps(st, indent=1))
