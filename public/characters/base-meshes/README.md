# Base meshes

Adapted from **Universal Base Characters** by Quaternius (https://quaternius.com),
licensed **CC0 1.0** (public domain). The "Regular" male and female bodies were
stripped of textures and simplified with gltf-transform / meshoptimizer:

- `*-high.glb`   – body ~3.7k triangles (ratio 0.30)
- `*-medium.glb` – body ~1.7k triangles (ratio 0.14)

Rig (65 bones), eye and eyebrow meshes are kept. Posing (A-pose) and body-type
shaping happen at runtime in `src/app/characters/base/quat.ts`.
