# Forma blockout – report

Low-poly blockout base meshes (male 1.80 m, female 1.68 m) built with Forma from the grey bodysuit turnaround (`refs/ref_sheet_source.png`), with a measured silhouette loop.

## Setup
- Forma: `forma-3d@0.4.2` (npm, exact pin in `package.json` + lockfile). Run with `npm ci`.
- Python venv: numpy 2.5.5, pillow 13.0.0, scikit-image 0.26.0, trimesh 5.2.2 (scipy comes with scikit-image).
- Reproduce: `npm ci && python3 -m venv .venv && .venv/bin/pip install numpy pillow scikit-image trimesh`, then
  `.venv/bin/python tools/ref_measure.py`, `.venv/bin/python tools/gen_forma.py`, `.venv/bin/python tools/loop.py <n>` (one iteration, both bodies), `.venv/bin/python tools/loop.py 13 --no-update --final`.

## Build approach (option 2)
- One parametric script `forma/body.forma` (+ `forma/head.forma`). All numbers are variables from `forma/params_<sex>.forma`, made by `tools/derive_params.py` from `refs/measurements.json`, the masks and the loop corrections (`forma/corrections_<sex>.json`).
- One closed quad loft per segment: pelvis, chest, neck, upper/lower leg, block foot, upper arm, forearm, mitten hand, head, ear blocks. Left side built at +X, right side is `mirror(x, union=false)`.
- The pieces overlap at the joints and are **not joined**. Join them in Blender (Bridge Edge Loops).
- Each piece is exported from Forma as its own part (`tools/build.mjs`). `tools/assemble.py` merges them into one OBJ (quads kept, one object per piece) and one GLB.

## Mesh stats (final)
| Mesh | Verts | Faces | Tris | Quads | N-gons | Limit |
|---|---|---|---|---|---|---|
| body (each sex) | 856 | 758 | 1652 | 728 (96%) | 30 (loft end caps) | ≤ 2500 tris ✓ |
| head (each sex) | 124 | 110 | 236 | 108 (98%) | 2 (loft end caps) | ≤ 800 tris ✓ |

- Forma eval (strict, every run, every part): 18 parts per body+head, all watertight, 0 non-manifold edges, 0 boundary edges (`previews/*/metrics.json` → `forma_eval`).
- Edge loops: at least 3 rings near every joint (shoulder UA0–UA2 + C4–C5, elbow UA4–UA6 + FA0–FA2, wrist FA4–FA6 + H0–H2, hip P0–P2 + UL0–UL2, knee UL5–UL7 + LL0–LL2, ankle LL6–LL8 + F2–F3).
- Flat shading: the GLBs carry no normals and no UVs, so Blender imports them flat-shaded. glTF holds triangles only; use the **OBJ** files to keep the quads.

## Final metrics (`previews/final/`)
| Body | View | IoU | Head mean/max cm | Torso | Arms | Legs |
|---|---|---|---|---|---|---|
| male | front | 0.934 | 0.80 / 4.8 | 2.19 / 21.2 | 0.35 / 1.2 | 0.24 / 1.5 |
| male | side | 0.971 | 0.25 / 1.0 | 0.22 / 0.8 | – | 0.17 / 1.0 |
| female | front | 0.930 | 0.54 / 2.0 | 2.28 / 17.5 | 0.31 / 1.5 | 0.22 / 1.0 |
| female | side | 0.966 | 0.26 / 1.0 | 0.26 / 0.9 | – | 0.15 / 0.8 |

Profile error = mean / max horizontal outline error per 1 cm row. The large torso max is the shoulder notch (see fix 1).

| Landmark (model − ref) | Male cm | Female cm |
|---|---|---|
| front_ankle | +1.2 | +0.8 |
| front_armpit | **+13.5** | **+12.0** |
| front_chin | +0.0 | +0.0 |
| front_crotch | -0.8 | -0.5 |
| front_fingertip | +0.2 | +0.2 |
| front_hip | +0.5 | +1.8 |
| front_knee | +1.0 | +2.0 |
| front_neck | +0.5 | +1.0 |
| front_neck_base | +1.0 | +2.0 |
| front_shoulder | +0.5 | +1.0 |
| front_top_of_head | +0.0 | +0.0 |
| front_waist | +1.8 | **+3.0** |
| front_wrist | +0.5 | +1.8 |
| side_ankle | +1.2 | +0.8 |
| side_chest | **+4.0** | -2.0 |
| side_chin | +0.0 | +0.0 |
| side_hip | +0.0 | **-3.0** |
| side_knee | -2.0 | -1.0 |
| side_neck | +0.2 | +0.5 |
| side_neck_base | +0.5 | +0.8 |
| side_top_of_head | +0.0 | +0.0 |
| side_waist | **+4.0** | +2.0 |

Arm angle error: male −2.5°, female −1.4° (limit 3° ✓).

### Limits
| Limit | Male | Female | Met |
|---|---|---|---|
| Front IoU ≥ 0.92 | 0.934 | 0.930 | ✓ |
| Side IoU ≥ 0.90 | 0.971 | 0.966 | ✓ |
| Arm angle within 3° | −2.5° | −1.4° | ✓ |
| Every landmark within 2 cm | 4 over | 4 over | ✗ |

The loop stopped at the 12-iteration limit. Landmarks over 2 cm, and why:
- **Armpit +13.5 / +12 cm.** A small V-notch opens at z≈1.46 / 1.37 between the top of the arm cap and the chest top. The detector reads the notch as the armpit. The real armpit gap is about 3 cm too low. A geometry fix, not a ref problem (fix 1).
- **Side waist +4 (M), front waist +3 (F).** The ref is not consistent: the front waist is 1.181 / 1.126 m but the side waist is 1.11 / 1.05 m (7 cm apart). One shape cannot match both. The model sits between them.
- **Side chest +4 (M).** The chest depth curve is almost flat, so the "deepest row" landmark moves easily. Depth error there is under 1 cm.
- **Side hip −3 (F).** The buttock is a 12-sided ring between two pelvis rings; there are too few rings to place the curve exactly.

## Iteration history
Iterations 1–2 are without loop corrections; correction updates start after iteration 3.

| Iter | M IoU F | M IoU S | M torso err cm | M arm err cm | M max LM cm | M arm ° | F IoU F | F IoU S | F torso err cm | F arm err cm | F max LM cm | F arm ° |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| iter_01 | 0.908 | 0.961 | 2.41 | 1.10 | 16.0 | -5.8 | 0.897 | 0.951 | 2.37 | 1.15 | 14.2 | -4.4 |
| iter_02 | 0.932 | 0.958 | 2.33 | 0.36 | 13.8 | -4.0 | 0.928 | 0.955 | 2.61 | 0.27 | 12.5 | -2.0 |
| iter_03 | 0.932 | 0.958 | 2.34 | 0.36 | 13.8 | -4.0 | 0.928 | 0.955 | 2.61 | 0.27 | 12.5 | -1.9 |
| iter_04 | 0.936 | 0.967 | 1.86 | 0.33 | 13.5 | -2.2 | 0.931 | 0.965 | 2.02 | 0.29 | 12.2 | -1.7 |
| iter_05 | 0.931 | 0.970 | 1.95 | 0.33 | 13.8 | -2.7 | 0.932 | 0.966 | 1.75 | 0.28 | 12.0 | -0.1 |
| iter_06 | 0.932 | 0.971 | 2.31 | 0.35 | 13.5 | -2.9 | 0.927 | 0.966 | 1.75 | 0.31 | 12.0 | -0.3 |
| iter_07 | 0.929 | 0.971 | 2.32 | 0.34 | 13.8 | -2.5 | 0.929 | 0.965 | 1.94 | 0.31 | 12.2 | -0.6 |
| iter_08 | 0.926 | 0.971 | 2.16 | 0.37 | 14.2 | -1.8 | 0.926 | 0.965 | 2.02 | 0.33 | 12.2 | +0.2 |
| iter_09 | 0.924 | 0.971 | 2.77 | 0.38 | 13.8 | -3.1 | 0.924 | 0.964 | 2.07 | 0.30 | 12.2 | +0.1 |
| iter_10 | 0.933 | 0.958 | 2.30 | 0.36 | 13.8 | -3.3 | 0.928 | 0.955 | 2.60 | 0.27 | 12.5 | -1.9 |
| iter_11 | 0.938 | 0.967 | 1.99 | 0.33 | 13.5 | -1.8 | 0.932 | 0.965 | 1.97 | 0.29 | 12.2 | -1.9 |
| iter_12 | 0.935 | 0.970 | 2.26 | 0.33 | 13.8 | -3.0 | 0.934 | 0.966 | 1.85 | 0.28 | 12.0 | -0.7 |
| final | 0.934 | 0.971 | 2.19 | 0.35 | 13.5 | -2.5 | 0.930 | 0.966 | 2.28 | 0.31 | 12.0 | -1.4 |

What changed:
- **01**: baseline, all parameters straight from the measurements.
- **02**: hand gets its own axis at the wrist (the ref hands hang more vertical than the arm). Shoulder joint lowered (45% from armpit to shoulder). Crotch cap raised and narrowed. Arm error 1.1 → 0.36 cm.
- **03**: loop updates on: ring widths, depths, centres, arm angle and joint x move toward the ref (damping 0.7). Added shoulder-width and armpit rules.
- **07**: upper-chest rings extended in under the deltoid (first notch fix).
- **10**: bug in the torso rule found. Where the model arm still merged with the torso, the measured width included the arm, so iterations 4–9 shrank the chest. Guard added and corrections reset (the old ones are in `previews/history/`). Second notch fix.
- **final**: render of the parameters after iteration 12, no update.

## Topology check
Male and female use the same script and ring counts, so both have 856 body / 124 head vertices and identical face lists (checked on the OBJs). You said this is no longer needed, but shape keys would work.

## Forma limits found (logged, not worked around inside Forma)
- Export writes one part. `add()` of overlapping parts is a CSG union: it triangulates every face and merges coplanar faces (loops lost). So the pieces are exported one by one and merged outside Forma.
- The WASM build cannot `load()` files. The Forma 4-view preview is therefore made by unioning the parts inside Forma; when a union fails strict mode it is rolled back and that part is left out of the preview only (often one hand).
- The 4-view preview is orthographic but each view frames itself; no camera or scale control. Not used for measuring.
- Forma's GLB exporter adds UVs, so the GLBs here are written with trimesh instead.
- Loft end caps are n-gons (30 on the body, 2 on the head).

## Top 5 things to fix by hand in Blender
1. **Shoulder notch / armpit:** bridge the arm cap into the chest top at the deltoid; then lift the armpit about 3 cm.
2. **Join the pieces:** bridge the overlapping rings at neck, shoulders, hips, knees, ankles, wrists into one skin; delete the hidden end caps.
3. **Pelvis and crotch:** the pelvis bottom is a flat cap between the thighs. Shape the crotch and the glutes (female side hip is 3 cm off).
4. **Hands:** mitten lofts. Hand thickness (Y) is a guess (9 cm across the palm, scaled for the female) because the front ref does not show it. Add the thumb.
5. **Head:** smooth jaw-to-neck transition, the ears are boxes, and the top of the head is an n-gon cap (grid-fill it). The nose exists only as silhouette depth.

## Files
- `forma/body.forma`, `forma/head.forma`, `forma/params_{male,female}.forma`, `forma/corrections_{male,female}.json`
- `tools/`: `ref_measure.py`, `masklib.py`, `gen_forma.py`, `derive_params.py`, `build.mjs`, `preview.mjs`, `assemble.py`, `render_silhouette.py`, `compare.py`, `loop.py`
- `refs/measurements.json`, `refs/masks/`, `refs/measurements_debug.png`
- `export/{male,female}_{body,head}.{glb,obj}`
- `previews/iter_01` … `iter_12`, `previews/final` (overlays: ref grey, model outline red, too much red fill, too little blue fill; Forma 4-view; metrics.json)
