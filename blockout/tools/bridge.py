"""Join the per-segment Forma lofts into one closed quad skin by bridging edge loops.

Forma (0.4.2) has no bridge/weld operation, so this runs on the exported part OBJs.
Every Forma loft is ring-major: vertex k*n+i is point i of ring k (rings in rising z).

Joins (each bridge = one band of quads across the gap left at the joint):
  pelvis top -> chest bottom, chest top -> neck bottom                     (12 -> 12)
  pelvis bottom ring split by a crotch vertex into two 8-loops -> upper legs (8 -> 8)
  upper leg -> lower leg -> foot (ankle ring)                                (8 -> 8)
  chest shoulder socket (4 quads removed at +-30 deg, rings C3-C5) -> upper arm (8 -> 8)
  upper arm -> forearm -> hand                                               (8 -> 8)
Kept caps: neck top (the head is a separate mesh), hand tips, foot soles.

Usage: .venv/bin/python tools/bridge.py <partsDir> <out_prefix>   -> <out_prefix>.obj / .glb + stats JSON
"""
import json
import math
import os
import sys
from collections import defaultdict, deque

import numpy as np
import trimesh

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from assemble import read_obj  # noqa: E402

N = {"pelvis": 12, "chest": 12, "neck": 12}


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


def bridge(V, faces, la, lb):
    m = best_match(V[la], V[lb])
    k = len(la)
    for i in range(k):
        j = (i + 1) % k
        faces.append([la[i], la[j], lb[m[j]], lb[m[i]]])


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


def join(parts_dir):
    parts, Vs, off = {}, [], 0
    for fn in sorted(os.listdir(parts_dir)):
        if not fn.endswith(".obj"):
            continue
        name = fn[2:-4]
        V, F = read_obj(os.path.join(parts_dir, fn))
        key = name.rsplit("_", 1)[0] if name.endswith(("_l", "_r")) else name
        p = Part(key, V, F, off)
        p.full = name
        parts[name] = p
        Vs.append(V)
        off += len(V)
    V = np.concatenate(Vs)
    keep_caps = {("neck", "top"), ("hand_l", "bottom"), ("hand_r", "bottom"), ("foot_l", "bottom"), ("foot_r", "bottom")}
    faces = []
    for name, p in parts.items():
        bot, top = set(p.ring(0)), set(p.ring(-1))
        for f in p.F:
            g = [i + p.off for i in f]
            if len(g) == p.n and len(f) > 4:  # an end cap
                end = "bottom" if set(g) == bot else "top"
                if (name, end) not in keep_caps:
                    continue
            faces.append(g)
    extra = []  # new vertices (crotch points)

    # chest shoulder sockets: remove the 4 quads between rings C3-C5 around +-x, bridge the arm into the hole
    ch = parts["chest"]
    removed_centres = set()
    for side, base in (("l", 0), ("r", 180)):
        hole = {}
        for r in (3, 4, 5):
            for d in (-30, 0, 30):
                hole[(r, d)] = ch.angle_index(r, base + d)
        hs = set(hole.values())
        faces = [f for f in faces if not (len(f) == 4 and set(f) <= hs)]
        removed_centres.add(hole[(4, 0)])
        loop = [hole[(3, -30)], hole[(3, 0)], hole[(3, 30)], hole[(4, 30)], hole[(5, 30)], hole[(5, 0)], hole[(5, -30)], hole[(4, -30)]]
        bridge(V, faces, loop, parts[f"upperarm_{side}"].ring(-1))
    # crotch: split the pelvis bottom ring with a centre vertex into two 8-loops
    pv = parts["pelvis"]
    back, front = pv.angle_index(0, 90), pv.angle_index(0, 270)
    mid = len(V) + len(extra)
    extra.append(0.5 * (V[back] + V[front]))
    ring_ang = {d: pv.angle_index(0, d) for d in range(0, 360, 30)}
    left = [ring_ang[d] for d in (270, 300, 330, 0, 30, 60, 90)] + [mid]
    right = [ring_ang[d] for d in (90, 120, 150, 180, 210, 240, 270)] + [mid]
    V = np.concatenate([V, np.array(extra)])
    bridge(V, faces, left, parts["upperleg_l"].ring(-1))
    bridge(V, faces, right, parts["upperleg_r"].ring(-1))
    # straight chains
    bridge(V, faces, parts["pelvis"].ring(-1), parts["chest"].ring(0))
    bridge(V, faces, parts["chest"].ring(-1), parts["neck"].ring(0))
    for s in ("l", "r"):
        bridge(V, faces, parts[f"upperleg_{s}"].ring(0), parts[f"lowerleg_{s}"].ring(-1))
        bridge(V, faces, parts[f"lowerleg_{s}"].ring(0), parts[f"foot_{s}"].ring(-1))
        bridge(V, faces, parts[f"upperarm_{s}"].ring(0), parts[f"forearm_{s}"].ring(-1))
        bridge(V, faces, parts[f"forearm_{s}"].ring(0), parts[f"hand_{s}"].ring(-1))
    # drop orphan vertices (socket centres) and re-index
    used = sorted({i for f in faces for i in f})
    remap = {o: n for n, o in enumerate(used)}
    V = V[used]
    faces = [[remap[i] for i in f] for f in faces]
    vol = orient(faces, V)
    return V, faces, vol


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
        "quad_ratio": round(sum(len(f) == 4 for f in faces) / len(faces), 3),
        "boundary_edges": sum(1 for c in ec.values() if c == 1),
        "non_manifold_edges": sum(1 for c in ec.values() if c > 2),
        "watertight": bool(tm.is_watertight), "winding_consistent": bool(tm.is_winding_consistent),
        "components": int(len(tm.split(only_watertight=False))), "volume_m3": round(float(tm.volume), 5),
    }, tm


def write(V, faces, out_prefix, name="body"):
    lines = [f"# Forma blockout, bridged into one skin by tools/bridge.py. Z up, metres, faces -Y.", f"o {name}"]
    lines += [f"v {x:.6f} {y:.6f} {z:.6f}" for x, y, z in V]
    lines += ["f " + " ".join(str(i + 1) for i in f) for f in faces]
    open(out_prefix + ".obj", "w").write("\n".join(lines) + "\n")
    tris = np.array([[f[0], f[i], f[i + 1]] for f in faces for i in range(1, len(f) - 1)])
    Vy = V[:, [0, 2, 1]] * np.array([1, 1, -1])  # Z up -> glTF Y up
    sc = trimesh.Scene()
    sc.add_geometry(trimesh.Trimesh(Vy, tris, process=False), node_name=name, geom_name=name)
    sc.export(out_prefix + ".glb", include_normals=False)


if __name__ == "__main__":
    V, F, _ = join(sys.argv[1])
    st, _ = check(V, F)
    write(V, F, sys.argv[2])
    print(json.dumps(st, indent=1))
