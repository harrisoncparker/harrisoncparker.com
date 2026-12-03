"""Shared helpers to read normalised silhouette masks (refs and model renders use the same canvas)."""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from ref_measure import PPM, canvas_shape, row_of_z, runs, x_of_col  # noqa: E402,F401


def _row(m, z):
    r = row_of_z(z)
    if r < 0 or r >= m.shape[0]:
        return []
    return runs(m[r])


def _w(run):
    return (run[1] - run[0] + 1) / PPM


def _cx(run):
    return x_of_col(0.5 * (run[0] + run[1]))


def front_centre_width(m, z):
    """Width of the run through X=0; below the crotch, outer extent of the two leg runs."""
    cc = m.shape[1] // 2
    rr = _row(m, z)
    c = [s for s in rr if s[0] <= cc <= s[1]]
    if c:
        return _w(c[0])
    left = [s for s in rr if s[1] < cc]
    right = [s for s in rr if s[0] > cc]
    if left and right:
        L = max(left, key=lambda s: s[1]); R = min(right, key=lambda s: s[0])
        return (R[1] - L[0] + 1) / PPM
    return 0.0


def leg_stats(m, z):
    """(half-width, |centre x|) of one leg, averaged over left and right (runs nearest X=0)."""
    cc = m.shape[1] // 2
    rr = _row(m, z)
    left = [s for s in rr if s[1] < cc]
    right = [s for s in rr if s[0] > cc]
    if not (left and right):
        c = [s for s in rr if s[0] <= cc <= s[1]]
        if c:  # legs touching: split the run at the centre
            s = c[0]
            return 0.25 * _w(s), abs(x_of_col(s[0])) * 0.5
        return 0.0, 0.0
    L = max(left, key=lambda s: s[1]); R = min(right, key=lambda s: s[0])
    return 0.25 * (_w(L) + _w(R)), 0.5 * (abs(_cx(L)) + abs(_cx(R)))


def side_edges(m, z):
    """(back, front) screen-x of the run through the centre column (front = +x = model -Y)."""
    cc = m.shape[1] // 2
    rr = _row(m, z)
    if not rr:
        return 0.0, 0.0
    c = [s for s in rr if s[0] <= cc <= s[1]]
    s = c[0] if c else min(rr, key=lambda s: min(abs(s[0] - cc), abs(s[1] - cc)))
    return x_of_col(s[0]), x_of_col(s[1])


def arm_samples(m, z_hi, z_lo, step=0.005):
    """[(z, |x centre|, horizontal width)] of the outermost (arm/hand) runs, L/R averaged."""
    cc = m.shape[1] // 2
    out = []
    for z in np.arange(z_hi, z_lo, -step):
        rr = _row(m, z)
        if len(rr) < 3:
            continue
        L, R = rr[0], rr[-1]
        if L[1] >= cc or R[0] <= cc or (L[0] <= cc <= L[1]) or (R[0] <= cc <= R[1]):
            continue
        out.append((float(z), 0.5 * (abs(_cx(L)) + abs(_cx(R))), 0.5 * (_w(L) + _w(R))))
    return out
