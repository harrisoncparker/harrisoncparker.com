import * as THREE from "three";
import { Tris, sweep } from "./simple";

/**
 * Lean masculine base (~8 heads, 1.8 m), ONE mesh.
 *
 * Hip topology follows the usual "separate the legs" rule: a front and a
 * back crotch vertex (Cf, Cb) hang below the hip ring and are shared by
 * both legs. Each leg's root loop is half the hip ring plus Cb and Cf,
 * so every leg gets a complete loop and the shared Cf-Cb edge forms the
 * crotch. Arms grow from a socket cut into the chest/shoulder rings.
 */
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const spow = (v: number, e: number) => Math.sign(v) * Math.pow(Math.abs(v), e);

interface Ring { y: number; rx: number; rz: number; z?: number; n?: number; front?: number; back?: number; nose?: number; ears?: number }

/** Detail levels: vertices per ring, and how many rings per key ring/limb segment. */
export const DETAIL = {
  low: { seg: 12, sub: 1 },
  medium: { seg: 16, sub: 1 },
  high: { seg: 24, sub: 2 },
  ultra: { seg: 32, sub: 3 },
} as const;
export type Detail = keyof typeof DETAIL;

const cr = (p0: number, p1: number, p2: number, p3: number, t: number) =>
  0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);

/** Insert smooth in-between rings (Catmull-Rom on height and radii). */
function subdivideRings(keys: Ring[], sub: number): Ring[] {
  if (sub <= 1) return keys;
  const out: Ring[] = [];
  const K = (i: number) => keys[Math.max(0, Math.min(keys.length - 1, i))];
  for (let i = 0; i < keys.length - 1; i++) {
    out.push(keys[i]);
    for (let j = 1; j < sub; j++) {
      const t = j / sub;
      const [a, b, c, d] = [K(i - 1), K(i), K(i + 1), K(i + 2)];
      const num = (f: (r: Ring) => number) => cr(f(a), f(b), f(c), f(d), t);
      out.push({
        y: b.y + (c.y - b.y) * t, // keep rows ordered
        rx: Math.max(0.01, num((r) => r.rx)),
        rz: Math.max(0.01, num((r) => r.rz)),
        z: num((r) => r.z ?? 0),
        n: (b.n ?? 2) + ((c.n ?? 2) - (b.n ?? 2)) * t,
        front: (b.front ?? 0) * (1 - t) + (c.front ?? 0) * t,
        back: (b.back ?? 0) * (1 - t) + (c.back ?? 0) * t,
        nose: (b.nose ?? 0) * (1 - t) + (c.nose ?? 0) * t,
        ears: Math.min(b.ears ?? 0, c.ears ?? 0) > 0 ? 0 : ((b.ears ?? 0) * (1 - t) + (c.ears ?? 0) * t) * (t > 0.3 && t < 0.7 ? 0.6 : 0.3),
      });
    }
  }
  out.push(keys[keys.length - 1]);
  return out;
}

/** Smooth a limb path (first point = socket centre) and its radii. */
function densify(path: THREE.Vector3[], radii: [number, number][], sub: number) {
  if (sub <= 1) return { path, radii };
  const curve = new THREE.CatmullRomCurve3(path, false, "centripetal");
  const R: [number, number][] = [[radii[0][0] * 1.06, radii[0][1] * 1.06], ...radii];
  const P: THREE.Vector3[] = [path[0]];
  const out: [number, number][] = [];
  const n = path.length - 1;
  for (let i = 0; i < n; i++) {
    for (let j = 1; j <= sub; j++) {
      const u = j / sub;
      P.push(curve.getPoint((i + u) / n));
      const w = u * u * (3 - 2 * u);
      out.push([R[i][0] + (R[i + 1][0] - R[i][0]) * w, R[i][1] + (R[i + 1][1] - R[i][1]) * w]);
    }
  }
  return { path: P, radii: out };
}

export function buildMasculine(detail: Detail = "high"): THREE.BufferGeometry {
  const { seg: N, sub } = DETAIL[detail];
  // Measured from the reference (feet at y = 0, 1.8 m tall).
  const rings: Ring[] = [
    { y: 0.9, rx: 0.136, rz: 0.098, n: 2.3 }, // 0 hip bottom: legs grow from here
    { y: 0.98, rx: 0.142, rz: 0.1, n: 2.4, back: 0.012 }, // 1 hips, slight seat
    { y: 1.1, rx: 0.12, rz: 0.088, n: 2.3 }, // 2 waist
    { y: 1.22, rx: 0.142, rz: 0.098, n: 2.4 }, // 3 lower ribs
    { y: 1.33, rx: 0.168, rz: 0.104, n: 2.6, front: 0.012 }, // 4 chest / armpit
    { y: 1.45, rx: 0.186, rz: 0.076, n: 2.5 }, // 5 shoulder line
    { y: 1.49, rx: 0.135, rz: 0.07, n: 2.3, z: -0.006 }, // 5b trapezius slope
    { y: 1.52, rx: 0.07, rz: 0.058, z: -0.008 }, // 6 neck base (traps slope up)
    { y: 1.572, rx: 0.047, rz: 0.05, z: -0.004 }, // 7 neck
    { y: 1.586, rx: 0.052, rz: 0.06, z: 0.03 }, // 8 under the jaw
    { y: 1.622, rx: 0.064, rz: 0.084, z: 0.022, n: 2.4 }, // 9 jaw
    { y: 1.672, rx: 0.07, rz: 0.094, z: 0.01, n: 2.3, nose: 0.022, ears: 0.012 }, // 10 cheeks
    { y: 1.722, rx: 0.073, rz: 0.1, z: 0.002, n: 2.2 }, // 11 brow
    { y: 1.77, rx: 0.06, rz: 0.083, z: -0.01 }, // 12 crown
  ];
  const top = V(0, 1.8, -0.014);
  const rows = subdivideRings(rings, sub);

  const ringV = rows.map((r) =>
    Array.from({ length: N }, (_, k) => {
      const a = (k / N) * Math.PI * 2; // 0 = front, PI/2 = left (+x)
      const e = 2 / (r.n ?? 2);
      const s = Math.sin(a), c = Math.cos(a);
      let x = r.rx * spow(s, e);
      let z = r.rz * spow(c, e) + (r.z ?? 0);
      if (r.front && c > 0) z += r.front * c;
      if (r.back && c < 0) z += r.back * c;
      if (r.nose && c > 0) z += r.nose * Math.pow(c, 40);
      if (r.ears) x += Math.sign(x) * r.ears * Math.max(0, 1 - Math.abs(c) / 0.28);
      return V(x, r.y, z);
    })
  );

  const t = new Tris();
  const RA = 4 * sub, RS = 5 * sub; // socket rows (armpit .. shoulder line)
  const c0 = Math.round(N / 8), c1 = N / 2 - c0;
  const inSocket = (k: number) => (k >= c0 && k < c1) || (k >= N - c1 && k < N - c0);
  for (let i = 0; i < rows.length - 1; i++) {
    const inside = V(0, (rows[i].y + rows[i + 1].y) / 2, 0);
    for (let k = 0; k < N; k++) {
      if (i >= RA && i < RS && inSocket(k)) continue;
      const k2 = (k + 1) % N;
      t.quad(ringV[i + 1][k], ringV[i + 1][k2], ringV[i][k2], ringV[i][k], inside);
    }
  }
  const last = ringV[ringV.length - 1];
  for (let k = 0; k < N; k++) t.add(last[k], last[(k + 1) % N], top, V(0, top.y - 0.05, 0));

  // ---- legs: each from its own full hip loop, sharing the crotch edge Cf-Cb ----
  const R0 = ringV[0];
  const h = N / 2;
  const Cf = V(0, 0.842, 0.055), Cb = V(0, 0.842, -0.062);
  for (const s of [1, -1]) {
    // left: front centre -> left side -> back centre, then down to Cb, Cf
    const side = s > 0 ? R0.slice(0, h + 1) : [R0[0], ...R0.slice(h).reverse()];
    const loop = [...side, Cb, Cf];
    const c = loop.reduce((acc, v) => acc.add(v), V(0, 0, 0)).divideScalar(loop.length);
    const L = densify([
      c,
      V(s * 0.08, 0.8, 0.002),
      V(s * 0.087, 0.66, 0.012),
      V(s * 0.092, 0.5, 0.018),
      V(s * 0.09, 0.37, -0.012),
      V(s * 0.096, 0.1, -0.012),
      V(s * 0.1, 0.05, 0.02),
      V(s * 0.106, 0.034, 0.09),
      V(s * 0.112, 0.022, 0.16),
    ], [
      [0.071, 0.077],
      [0.059, 0.064],
      [0.045, 0.048],
      [0.047, 0.056],
      [0.028, 0.032],
      [0.038, 0.04],
      [0.045, 0.03],
      [0.04, 0.017],
    ], sub);
    sweep(t, loop, L.path, L.radii);
  }

  // ---- arms: hang close, hands reach mid-thigh ----
  for (const s of [1, -1]) {
    const cols = s > 0 ? Array.from({ length: c1 - c0 + 1 }, (_, i) => c0 + i) : Array.from({ length: c1 - c0 + 1 }, (_, i) => N - c1 + i);
    // socket loop: shoulder row (front..back), down the back edge, armpit row (back..front), up the front edge
    const down = Array.from({ length: RS - RA - 1 }, (_, i) => RS - 1 - i);
    const loop = [
      ...cols.map((k) => ringV[RS][k % N]),
      ...down.map((r) => ringV[r][cols[cols.length - 1] % N]),
      ...[...cols].reverse().map((k) => ringV[RA][k % N]),
      ...[...down].reverse().map((r) => ringV[r][cols[0] % N]),
    ];
    const c = loop.reduce((acc, v) => acc.add(v), V(0, 0, 0)).divideScalar(loop.length);
    const A = densify([
      c,
      V(s * 0.208, 1.4, 0.0),
      V(s * 0.218, 1.28, -0.008),
      V(s * 0.232, 1.14, -0.016),
      V(s * 0.242, 1.06, 0.0),
      V(s * 0.256, 0.95, 0.014),
      V(s * 0.262, 0.89, 0.02),
      V(s * 0.264, 0.82, 0.02),
    ], [
      [0.047, 0.05],
      [0.04, 0.042],
      [0.035, 0.036],
      [0.038, 0.04],
      [0.022, 0.03],
      [0.018, 0.045],
      [0.012, 0.03],
    ], sub);
    sweep(t, loop, A.path, A.radii);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(t.pos, 3));
  g.computeVertexNormals();
  return g;
}
