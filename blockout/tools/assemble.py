"""Merge the per-segment Forma OBJs into one OBJ (quads kept, one object per segment) and one GLB.

Usage: .venv/bin/python tools/assemble.py <partsDir> <out_prefix>
Writes <out_prefix>.obj (Z up, as Forma writes it) and <out_prefix>.glb (glTF Y up, no UVs,
no normals -> imports flat-shaded). Prints face stats as JSON.
"""
import json
import sys
import os

import numpy as np
import trimesh


def read_obj(path):
    V, Fs = [], []
    for line in open(path):
        if line.startswith("v "):
            V.append([float(t) for t in line.split()[1:4]])
        elif line.startswith("f "):
            Fs.append([int(t.split("/")[0]) - 1 for t in line.split()[1:]])
    return np.array(V), Fs


def assemble(parts_dir, out_prefix):
    names = sorted(n[:-4] for n in os.listdir(parts_dir) if n.endswith(".obj"))
    lines = ["# Forma blockout, assembled by tools/assemble.py. Z up, metres, faces -Y."]
    off = 0
    scene = trimesh.Scene()
    st = {"parts": {}, "verts": 0, "faces": 0, "tris": 0, "quads": 0, "ngons": 0, "triangles_faces": 0}
    for n in names:
        V, Fs = read_obj(os.path.join(parts_dir, n + ".obj"))
        lines.append(f"o {n[2:]}")
        lines += [f"v {x:.6f} {y:.6f} {z:.6f}" for x, y, z in V]
        lines += ["f " + " ".join(str(i + 1 + off) for i in f) for f in Fs]
        off += len(V)
        tris = [[f[0], f[i], f[i + 1]] for f in Fs for i in range(1, len(f) - 1)]
        Vy = V[:, [0, 2, 1]] * np.array([1, 1, -1])  # Z up -> glTF Y up
        mesh = trimesh.Trimesh(Vy, np.array(tris), process=False)
        scene.add_geometry(mesh, node_name=n[2:], geom_name=n[2:])
        q = sum(len(f) == 4 for f in Fs); t3 = sum(len(f) == 3 for f in Fs); ng = sum(len(f) > 4 for f in Fs)
        st["parts"][n] = {"verts": len(V), "faces": len(Fs), "tris": len(tris), "quads": q}
        st["verts"] += len(V); st["faces"] += len(Fs); st["tris"] += len(tris)
        st["quads"] += q; st["ngons"] += ng; st["triangles_faces"] += t3
    open(out_prefix + ".obj", "w").write("\n".join(lines) + "\n")
    scene.export(out_prefix + ".glb", include_normals=False)
    st["quad_ratio"] = round(st["quads"] / max(st["faces"], 1), 3)
    return st


if __name__ == "__main__":
    print(json.dumps(assemble(sys.argv[1], sys.argv[2]), indent=1))
