# Forma blockout – notes

- Forma: `forma-3d@0.4.2` (npm, pinned in package.json/package-lock.json, `npm ci` then `npx forma`). Source commit checked: bbd1023.
- Python venv: numpy 2.5.5, pillow 13.0.0, scikit-image 0.26.0, trimesh 5.2.2 (`python3 -m venv .venv && .venv/bin/pip install numpy pillow scikit-image trimesh`).
- Refs: `refs/ref_*.png` were not in the repo. Cropped from the supplied sheet (`refs/ref_sheet_source.png`). No `*_base_guide.png` files were supplied; `refs/topology_guide_mesh_study.png` is the Pinterest mesh-study screenshot (topology only).

## What Forma really supports (v0.4.2)
- Forma-Pipe primitives: box, cyl, cone, sphere, revolve, loft (polygon sections, segs 8..128), tube, sweep, extrude2d; ops: add/cut/intersect (CSG), mirror, scale/rot/move, bevel, subsurf, decimate.
- `forma eval --strict` reports V/F, WT (watertight), NM (non-manifold), genus, bbox per part.
- `--render` 4-view PNG is orthographic (Front/Right/Top + Iso), but each view auto-frames its own extents: no camera, scale or ppm control. Named single views only (`--view front|right|...`).
- `--draw` SVG blueprint: orthographic, auto-dimensioned, fixed 1200x900.
- No bridge or weld op: joints are bridged in Python (`tools/bridge.py`).
- Export writes ONE part (last assigned or named). `add()` of overlapping parts runs a CSG boolean (triangulated output). It only appends without CSG when bounding boxes do not overlap.

## Topology note
CSG union output depends on where parts intersect, so a joined body cannot keep a fixed vertex order, and the union triangulates every face. The build therefore keeps one quad loft per segment (see REPORT.md).
