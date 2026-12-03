"""True orthographic silhouettes of exported GLBs, on the same canvas / px-per-metre as the
normalised ref masks (tools/ref_measure.py: PPM, canvas 1.4 x 2.0 m, feet on the bottom row).

Front: view along +Y (camera at -Y looking at the face): screen x = model X.
Side:  camera at +X: screen x = -Y, so the face points to +x like the side refs.

Usage: .venv/bin/python tools/render_silhouette.py out_prefix a.glb [b.glb ...]
Writes out_prefix_front.png and out_prefix_side.png (white = model).
"""
import os
import sys

import numpy as np
import trimesh
from PIL import Image, ImageDraw

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from ref_measure import CANVAS_W_M, PPM, canvas_shape  # noqa: E402


def load_zup(paths):
    """Load GLBs with trimesh (glTF Y up) and return triangles in model Z-up coordinates."""
    tris = []
    for p in paths:
        sc = trimesh.load(p, force="scene")
        for m in sc.dump():
            V = np.asarray(m.vertices)
            Vz = np.c_[V[:, 0], -V[:, 2], V[:, 1]]  # Y up -> Z up
            tris.append(Vz[np.asarray(m.faces)])
    return np.concatenate(tris)


def raster(tri2d):
    H, W = canvas_shape()
    img = Image.new("L", (W, H), 0)
    d = ImageDraw.Draw(img)
    for t in tri2d:
        px = [((x + CANVAS_W_M / 2) * PPM - 0.5, H - 0.5 - z * PPM) for x, z in t]
        d.polygon(px, fill=255)
    return np.array(img) > 0


def silhouettes(paths):
    T = load_zup(paths)
    front = raster(T[:, :, [0, 2]])
    side = raster(np.stack([-T[:, :, 1], T[:, :, 2]], -1))
    return front, side


if __name__ == "__main__":
    out = sys.argv[1]
    f, s = silhouettes(sys.argv[2:])
    Image.fromarray((f * 255).astype(np.uint8)).save(out + "_front.png")
    Image.fromarray((s * 255).astype(np.uint8)).save(out + "_side.png")
