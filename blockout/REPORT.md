# Forma blockout – report

Low-poly blockout base meshes (male 1.80 m, female 1.68 m) built with Forma from the grey bodysuit turnaround (`refs/ref_sheet_source.png`), with a measured silhouette loop. This is **run 2** (segments with gaps, bridged into one skin). Run 1 (overlapping segments, not joined) is archived in `previews/run1_segments/`.

## Setup
- Forma: `forma-3d@0.4.2` (npm, exact pin in `package.json` + lockfile). Run with `npm ci`.
- Python venv: numpy 2.5.5, pillow 13.0.0, scikit-image 0.26.0, trimesh 5.2.2 (scipy comes with scikit-image).
- Reproduce: `npm ci && python3 -m venv .venv && .venv/bin/pip install numpy pillow scikit-image trimesh`, then
  `.venv/bin/python tools/ref_measure.py`, `.venv/bin/python tools/gen_forma.py`, `.venv/bin/python tools/loop.py <n>` (one iteration, both bodies), `.venv/bin/python tools/loop.py 13 --no-update --final`.

## Build approach (run 2: segments + bridged skin)
- One parametric script `forma/body.forma` (+ `forma/head.forma`). All numbers are variables from `forma/params_<sex>.forma`, made by `tools/derive_params.py` from `refs/measurements.json`, the masks and the loop corrections (`forma/corrections_<sex>.json`).
- One closed quad loft per segment: pelvis, chest, neck (12 points per ring); upper/lower leg, foot, upper arm, forearm, mitten hand (8 points per ring); head + ear blocks. Left side at +X, right side is `mirror(x, union=false)`.
- The segments stop **1.2 cm short of each joint** (a gap, not an overlap).
- Forma has no bridge or weld operation. `tools/bridge.py` reads the exported part OBJs and joins them into one skin:
  - removes the end caps at the joints;
  - bridges each gap with one band of quads (best cyclic match of the two rings): pelvis→chest→neck, upper leg→lower leg→foot, upper arm→forearm→hand;
  - shoulder sockets: removes 4 chest quads at ±X (rings C3–C5) and bridges the 8-vertex hole to the top of the upper arm;
  - crotch: adds one centre vertex (dropped below the pelvis ring) that splits the pelvis bottom ring into two 8-vertex loops. Each thigh band gets one extra edge loop on a smooth (Hermite) curve, so the crotch is round, not flat;
  - head: bridges the neck top ring (under the jaw) to head ring D1; ring D0 (the small jaw cap) is dropped;
  - ears: the head quad nearest each Forma ear box is extruded to the box's size;
  - fills every open end (foot soles, hand tips, top of head) with a quad "ladder" fill: no n-gons;
  - makes the winding consistent and outward.
- Three skins per sex: `{sex}_full` (body + head, one closed skin, the main result), plus `{sex}_body` and `{sex}_head` (split at the neck, each closed with a quad fill).
- Male and female are separate models (no shared mesh, no shape keys needed). They happen to have the same topology because they use the same script.

## Mesh stats (final, each sex)
| Mesh | Verts | Faces | Tris | Quads | N-gons | Limit |
|---|---|---|---|---|---|---|
| full | 839 | 837 | 1674 | 837 (100%) | 0 | ≤ 3300 tris (body + head limits) ✓ |
| body | 735 | 733 | 1466 | 733 (100%) | 0 | ≤ 2500 tris ✓ |
| head | 116 | 114 | 228 | 114 (100%) | 0 | ≤ 800 tris ✓ |

Skin check (all 3 skins, both sexes, `metrics.json` → `skin_check`): watertight ✓, 0 boundary edges, 0 non-manifold edges, 0 triangles, 0 n-gons, winding consistent, 1 component.
- Forma eval (strict, every part, every run): all parts watertight, 0 non-manifold edges.
- Edge loops at the joints (rings + bridge band): shoulder UA0–UA1 + C3–C5; elbow UA3–UA4 + FA0–FA1; wrist FA4–FA5 + H0–H1; hip P0 + smoothed loop + UL5–UL4; knee UL4–UL5 + LL0–LL1; ankle LL5–LL6 + F3; neck N1–N2 + D1–D2. At least 3 everywhere ✓.
- Flat shading: the GLBs carry no normals and no UVs. glTF holds triangles only; use the **OBJ** files to keep the quads.

## Final metrics (`previews/final/`)
| Body | View | IoU | Head mean/max cm | Torso | Arms | Legs |
|---|---|---|---|---|---|---|
| male | front | 0.944 | 0.80 / 4.8 | 1.12 / 21.8 | 0.35 / 1.4 | 0.19 / 1.2 |
| male | side | 0.975 | 0.23 / 1.0 | 0.16 / 0.6 | – | 0.14 / 0.9 |
| female | front | 0.939 | 0.54 / 2.0 | 1.47 / 19.2 | 0.27 / 1.0 | 0.36 / 15.0 |
| female | side | 0.968 | 0.26 / 1.0 | 0.22 / 0.8 | – | 0.14 / 0.8 |

Profile error = mean / max horizontal outline error per 1 cm row. The large maximum values come from single rows where the hand or arm meets the torso or leg outline in the ref.

| Landmark (model − ref) | Male cm | Female cm |
|---|---|---|
| front_ankle | -0.8 | -1.0 |
| front_armpit | -0.8 | -1.8 |
| front_chin | +0.0 | +0.0 |
| front_crotch | -0.5 | -0.8 |
| front_fingertip | +0.2 | +0.2 |
| front_hip | **-3.2** | -0.8 |
| front_knee | +1.5 | +2.0 |
| front_neck | +0.2 | +0.2 |
| front_neck_base | +0.5 | +0.8 |
| front_shoulder | +1.0 | +1.2 |
| front_top_of_head | +0.0 | +0.0 |
| front_waist | +0.2 | +0.0 |
| front_wrist | +0.2 | +0.2 |
| side_ankle | -0.8 | -0.9 |
| side_chest | **+4.0** | -2.0 |
| side_chin | +0.0 | +0.0 |
| side_hip | -1.0 | +0.0 |
| side_knee | +0.0 | -1.0 |
| side_neck | +0.2 | +0.5 |
| side_neck_base | +0.2 | +0.8 |
| side_top_of_head | +0.0 | +0.0 |
| side_waist | -2.0 | **+3.0** |

Arm angle error: male -0.02°, female +0.08°.

### Limits
| Limit | Male | Female | Met |
|---|---|---|---|
| Front IoU ≥ 0.92 | 0.944 | 0.939 | ✓ |
| Side IoU ≥ 0.90 | 0.975 | 0.968 | ✓ |
| Arm angle within 3° | -0.02° | +0.08° | ✓ |
| Every landmark within 2 cm | 2 over | 1 over | ✗ |

The loop stopped at the 12-iteration limit. Landmarks over 2 cm, and why:
- **Male front hip −3.25 cm.** The hip detector takes the first row at 95% of the maximum width below the waist. The model pelvis widens a little more smoothly than the ref, so the 95% row is lower. The width error at the hip is under 1 cm.
- **Male side chest +4 cm.** The chest depth curve is almost flat, so the "deepest row" moves easily. Depth error there is under 1 cm.
- **Female side waist +3 cm.** The ref is not consistent: the front waist and the side waist are about 7 cm apart. One shape cannot match both; the model sits between them.
- The run-1 armpit error (+13.5 / +12 cm) is gone: the shoulder socket removes the notch. Armpit is now −0.75 / −1.75 cm.

## Iteration history (run 2)
| Iter | M IoU F | M IoU S | M arm err cm | M max LM cm | M arm ° | F IoU F | F IoU S | F arm err cm | F max LM cm | F arm ° |
|---|---|---|---|---|---|---|---|---|---|---|
| iter_01 | 0.928 | 0.965 | 0.56 | 3.5 | +0.83 | 0.922 | 0.960 | 0.54 | 4.0 | +0.97 |
| iter_02 | 0.921 | 0.972 | 0.64 | 3.25 | +0.44 | 0.914 | 0.968 | 0.61 | 3.5 | +0.36 |
| iter_03 | 0.912 | 0.974 | 0.79 | 4.0 | +0.26 | 0.907 | 0.968 | 0.75 | 4.0 | +0.01 |
| iter_04 | 0.909 | 0.975 | 0.85 | 4.0 | -0.37 | 0.905 | 0.968 | 0.80 | 3.75 | -0.23 |
| iter_05 | 0.920 | 0.975 | 0.69 | 4.0 | -0.85 | 0.917 | 0.968 | 0.56 | 3.0 | -0.57 |
| iter_06 | 0.926 | 0.975 | 0.56 | 4.0 | -0.28 | 0.921 | 0.968 | 0.49 | 3.0 | -0.18 |
| iter_07 | 0.928 | 0.975 | 0.53 | 4.0 | +0.23 | 0.923 | 0.968 | 0.46 | 3.0 | -0.11 |
| iter_08 | 0.925 | 0.975 | 0.58 | 4.0 | -0.06 | 0.923 | 0.968 | 0.46 | 3.0 | -0.09 |
| iter_09 | 0.924 | 0.975 | 0.59 | 4.0 | -0.06 | 0.923 | 0.968 | 0.46 | 3.0 | -0.17 |
| iter_10 | 0.926 | 0.975 | 0.61 | 4.0 | -0.33 | 0.924 | 0.968 | 0.46 | 3.0 | -0.39 |
| iter_11 | 0.928 | 0.975 | 0.62 | 4.0 | -0.03 | 0.931 | 0.968 | 0.38 | 3.0 | -0.12 |
| iter_12 | 0.930 | 0.975 | 0.63 | 4.0 | -0.09 | 0.932 | 0.968 | 0.37 | 3.0 | -0.21 |
| final | 0.944 | 0.975 | 0.35 | 4.0 | -0.02 | 0.939 | 0.968 | 0.27 | 3.0 | +0.08 |

What changed:
- **01**: baseline of the new build (gaps + bridged skin), loop updates on.
- **01–04**: front IoU went down (0.928 → 0.909 male). Cause: the deltoid width rule measured the outline at the bridge band, not at the arm, so it grew the upper arm by 26%.
- **05**: deltoid rule moved to the height of the first arm ring (UA0); `top` and `sock` reset. IoU recovers.
- **09–12**: per-ring arm-width corrections oscillated (0.53–1.64×) near the elbow, where the ring outlines overlap. This made spiky elbows.
- **final** (render 13): arm-width rule changed to one shared factor per segment (median of the rings); the oscillating per-ring arm corrections removed (backup in `previews/iter_12/`). Render without update. Front IoU 0.930 → 0.944 (male), 0.932 → 0.939 (female).

- **final** (render 14): head joined to the neck, quad cap fills, ear extrusion, round crotch. Silhouettes use the full skin. Same corrections, no update.

- **15–17, final** (render 18): pelvis rings P1/P2 spaced evenly between crotch and hip (they were 3 mm apart, which made a ledge), their corrections reset, 3 loop iterations. Ears extruded in 2 steps (tilted back); 2-segment thumb on each hand. Front IoU 0.950 / 0.944.

- **final** (render 19): head changed to a simple box (5 rectangular rings, chamfered jaw and top, 58 quads). No ears or nose: they will be separate objects. The head is no longer fitted to the outline (head profile error ~2.5 cm front, by design). Front IoU 0.942 / 0.934, side 0.955 / 0.946.

## Topology check
- Full skin: 839 verts, 837 faces, all quads. Male and female have the same face list (same script); they are still separate models.
- Poles: the crotch centre vertex (valence 4 on each side), two 5-poles per shoulder socket corner, and the ends of each ladder fill.

## Forma limits found (logged, not worked around inside Forma)
- No bridge or weld operation. The joints are bridged in Python (`tools/bridge.py`).
- Export writes one part. `add()` of overlapping parts is a CSG union: it triangulates every face and merges coplanar faces (loops lost). So the pieces are exported one by one and merged outside Forma.
- The WASM build cannot `load()` files. The Forma 4-view preview is therefore made by unioning the parts inside Forma; when a union fails strict mode it is rolled back and that part is left out of the preview only (often one hand).
- The 4-view preview is orthographic but each view frames itself; no camera or scale control. Not used for measuring.
- Forma's GLB exporter adds UVs, so the GLBs here are written with trimesh instead.
- Loft end caps are n-gons. `tools/bridge.py` removes them or fills the open loops with quads, so the exports have no n-gons.
- The Forma 4-view shows the separate pieces with gaps at the joints, because the bridging happens after Forma.

## Top 5 things to fix by hand in Blender
1. **Glutes:** shape the buttock curve and the gluteal fold (the hip ledge is fixed).
2. **Chest and shoulder:** the socket band is a straight bridge. Shape the pecs, the deltoid and the trapezius; male chest depth peak is 4 cm high.
3. **Hands:** mitten with a simple 2-segment thumb. Thickness is a guess. Split the fingers if needed.
4. **Head:** simple box by design. Nose and ears will be separate objects.
5. **Feet:** block feet with a flat sole. Shape the heel, the arch and the toes.

Done automatically (were hand fixes before): head joined to the neck, n-gon caps filled with quads, crotch rounded, hip ledge removed, thumbs, ear shape.

## Files
- `forma/body.forma`, `forma/head.forma`, `forma/params_{male,female}.forma`, `forma/corrections_{male,female}.json`
- `tools/`: `ref_measure.py`, `masklib.py`, `gen_forma.py`, `derive_params.py`, `build.mjs`, `preview.mjs`, `assemble.py`, `bridge.py`, `render_silhouette.py`, `compare.py`, `loop.py`
- `refs/measurements.json`, `refs/masks/`, `refs/measurements_debug.png`
- `export/{male,female}_full.{glb,obj}` (body + head, one skin), `export/{male,female}_{body,head}.{glb,obj}` (split at the neck), `export/{male,female}_body_pieces.{glb,obj}` (Forma pieces with gaps)
- `previews/iter_01` … `iter_12`, `previews/final` (overlays: ref grey, model outline red, too much red fill, too little blue fill; Forma 4-view; metrics.json)
- `previews/run1_segments/`: run 1 archive
