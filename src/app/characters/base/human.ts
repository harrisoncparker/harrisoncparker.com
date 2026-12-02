import * as THREE from "three";

/**
 * Parametric base human, ONE continuous low-poly mesh.
 *
 * Shapes are measured from the reference base models (front width and side
 * depth, row by row, in pixels of the reference image) for a masculine and a
 * feminine figure. `sex` blends between the two tables; weight, muscle, age
 * and height then push the blended shape around (the variations reference).
 *
 * Topology: torso + neck + head are one stack of rings. Arms are swept out of
 * a socket cut into the armpit/shoulder rings; legs are swept out of the hip
 * ring plus a front and back crotch vertex shared by both legs, so each leg
 * gets a full loop. Hands and feet are the ends of those sweeps.
 */
export interface HumanParams {
  sex: number; // 0 masculine .. 1 feminine
  weight: number; // 0 slim .. 0.5 base .. 1 heavy
  muscle: number; // 0 soft .. 0.5 base .. 1 muscular
  height: number; // metres
  age?: number; // 0 young .. 1 old (subtle)
  detail?: "medium" | "high" | "ultra";
}

export type Part = "suit" | "skin" | "eye" | "brow";

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const lerp = THREE.MathUtils.lerp;
const clamp = THREE.MathUtils.clamp;
const spow = (v: number, e: number) => Math.sign(v) * Math.pow(Math.abs(v), e);
type V3 = THREE.Vector3;

const DETAIL = { medium: { seg: 16, sub: 1 }, high: { seg: 24, sub: 2 }, ultra: { seg: 32, sub: 3 } } as const;

// ---------------------------------------------------------------- measured tables
// Torso/neck/head rows: [height fraction, half width, half depth, depth centre] (px)
// extras: superellipse n, ears, nose, chest lobes (pecs/bust), seat
type Row = [number, number, number, number];
const M_H = 903, F_H = 883; // reference figure heights in px
const M_ROWS: Row[] = [
  [0.515, 76, 42, 12], // 0 hip bottom (legs grow from here)
  [0.55, 71, 43, 12], // 1 hips / seat
  [0.59, 63, 40, 14], // 2 low hips
  [0.645, 51, 36, 16], // 3 waist
  [0.69, 52, 38, 15.5], // 4 ribs
  [0.738, 61, 46, 14], // 5 armpit / chest (arm socket bottom)
  [0.79, 95, 44, 7], // 6 shoulder line (arm socket top)
  [0.83, 76, 32, -3], // 7 trapezius
  [0.847, 34, 23, -3.5], // 8 neck base (suit neckline)
  [0.868, 25, 21, 1], // 9 neck
  [0.884, 26, 36, 16], // 10 under the jaw
  [0.9, 31, 39.5, 16.5], // 11 jaw
  [0.925, 37, 48, 14], // 12 cheeks (ears, nose)
  [0.948, 39.5, 46.5, 9.5], // 13 temples
  [0.973, 36, 42.5, 9.5], // 14 upper skull
  [0.991, 25, 28, 9.5], // 15 crown
];
const F_ROWS: Row[] = [
  [0.515, 79, 44, 11],
  [0.56, 75, 47.5, 7.5],
  [0.6, 64, 42, 11],
  [0.675, 41.5, 35, 15],
  [0.712, 46, 38, 16],
  [0.748, 51, 43, 17],
  [0.79, 80, 38, 5],
  [0.83, 63, 28, -5],
  [0.846, 25, 19, -8],
  [0.868, 17.5, 16.5, -4],
  [0.884, 18, 30, 10],
  [0.9, 32, 35, 12],
  [0.922, 36, 46.5, 8.5],
  [0.945, 38, 45, 4],
  [0.973, 35.5, 42, 4],
  [0.991, 24.5, 27, 4],
];
const ROW_N = [2.3, 2.4, 2.3, 2.2, 2.3, 2.5, 2.6, 2.3, 2.1, 2, 2.6, 2.8, 2.4, 2.2, 2.1, 2];
const TOP = { M: [1, 9], F: [1, 4] }; // [fraction, depth centre]
const SOCKET_BOTTOM = 5, SOCKET_TOP = 6, NECKLINE = 8;

// Limbs: [height fraction, |x|, z, half width, half depth] (px)
type Pt = [number, number, number, number, number];
const M_LEG: Pt[] = [
  [0.48, 45, 14.5, 33, 37.5], [0.44, 49, 12.5, 29.5, 34.5], [0.4, 52, 10, 25, 30], [0.36, 56, 6.5, 21, 25.5],
  [0.32, 63, 3.5, 20.5, 22.5], [0.28, 66, -6, 24, 25], [0.245, 69, -14, 27, 28.5], [0.2, 73, -15.5, 22, 24.5],
  [0.15, 77.5, -15, 15.5, 19], [0.095, 83, -15, 12.5, 15],
];
const F_LEG: Pt[] = [
  [0.48, 43.5, 12, 34, 40], [0.445, 44, 11, 31.5, 36], [0.41, 45, 9.5, 27, 31.5], [0.374, 46.5, 7.5, 23, 26.5],
  [0.338, 48, 5, 20, 22], [0.3, 55.5, -7, 21.5, 24], [0.265, 59, -15.5, 26, 27.5], [0.229, 60.5, -18, 23.5, 27],
  [0.17, 64.5, -17, 16.5, 20.5], [0.09, 69, -15, 11, 14],
];
// foot: [height fraction of centre, |x|, z, half width, half height]
const M_FOOT: Pt[] = [[0.05, 85, -10, 16, 22], [0.035, 88, 15, 20, 17], [0.022, 91, 45, 20, 12], [0.012, 93, 70, 14, 6]];
const F_FOOT: Pt[] = [[0.05, 72, -10, 13, 19], [0.033, 75, 15, 17, 15], [0.02, 78, 45, 17, 10], [0.01, 80, 68, 12, 5]];
// arm: deltoid, upper arm, elbow, forearm, wrist, palm, fingertips. Half width = side, half depth = forward.
const M_ARM: Pt[] = [[0.74, 93, 8, 23, 26], [0.7, 111, 6, 21.5, 23], [0.655, 135, 2, 20, 21], [0.615, 150, 6, 19.5, 21], [0.557, 179, 12, 11, 15], [0.51, 186, 14, 13, 22], [0.458, 194, 14, 8, 16]];
const F_ARM: Pt[] = [[0.735, 79, 8, 19.5, 21], [0.701, 96, 6, 17.5, 19], [0.655, 120, 3, 17, 18], [0.62, 134, 6, 17, 18.5], [0.556, 166, 10, 10, 13], [0.515, 172, 12, 11.5, 19], [0.463, 176, 12, 7, 14]];
const ARM_WRIST = 4; // index in the arm table
const LEG_ANKLE = M_LEG.length - 1;

// ---------------------------------------------------------------- mesh helpers

class Tris {
  pos: number[] = [];
  part: Part[] = [];
  add(a: V3, b: V3, c: V3, inside: V3, part: Part) {
    const n = c.clone().sub(b).cross(a.clone().sub(b));
    const cen = a.clone().add(b).add(c).divideScalar(3);
    const [p, q, r] = n.dot(cen.sub(inside)) < 0 ? [a, c, b] : [a, b, c];
    this.pos.push(p.x, p.y, p.z, q.x, q.y, q.z, r.x, r.y, r.z);
    this.part.push(part);
  }
  quad(a: V3, b: V3, c: V3, d: V3, inside: V3, part: Part) {
    this.add(a, b, c, inside, part);
    this.add(a, c, d, inside, part);
  }
}

const cr = (p0: number, p1: number, p2: number, p3: number, t: number) =>
  0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);

/** Sweep from an existing loop along a smoothed path; partAt(segment) colours each band. */
function sweep(t: Tris, loop: V3[], keys: V3[], keyRadii: [number, number][], sub: number, partAt: (keyIndex: number) => Part) {
  // densify the path with Catmull-Rom, keeping track of which key segment each sample is in
  const curve = new THREE.CatmullRomCurve3(keys, false, "centripetal");
  const R: [number, number][] = [[keyRadii[0][0] * 1.04, keyRadii[0][1] * 1.04], ...keyRadii];
  const path: V3[] = [keys[0]], radii: [number, number][] = [], seg: number[] = [];
  const nk = keys.length - 1;
  for (let i = 0; i < nk; i++)
    for (let j = 1; j <= sub; j++) {
      const u = j / sub, w = u * u * (3 - 2 * u);
      path.push(sub > 1 ? curve.getPoint((i + u) / nk) : keys[i + 1]);
      radii.push([lerp(R[i][0], R[i + 1][0], w), lerp(R[i][1], R[i + 1][1], w)]);
      seg.push(i);
    }
  const n = path.length;
  const T = path.map((_, i) => path[Math.min(n - 1, i + 1)].clone().sub(path[Math.max(0, i - 1)]).normalize());
  let N0 = V(0, 0, 1).sub(T[0].clone().multiplyScalar(T[0].z));
  if (N0.lengthSq() < 1e-6) N0 = V(0, 1, 0);
  const Ns = [N0.normalize()];
  for (let i = 1; i < n; i++) {
    const m = Ns[i - 1].clone().sub(T[i].clone().multiplyScalar(Ns[i - 1].dot(T[i])));
    Ns.push(m.lengthSq() < 1e-8 ? Ns[i - 1].clone() : m.normalize());
  }
  const X = (i: number) => Ns[i].clone().cross(T[i]).normalize();
  const X0 = X(0);
  const ang = loop.map((v) => {
    const d = v.clone().sub(path[0]);
    return Math.atan2(d.dot(Ns[0]), d.dot(X0));
  });
  const rings: V3[][] = [loop];
  for (let i = 1; i < n; i++) {
    const Xi = X(i), Ni = Ns[i];
    const [ra, rb] = radii[i - 1];
    rings.push(ang.map((a) => path[i].clone().addScaledVector(Xi, Math.cos(a) * ra).addScaledVector(Ni, Math.sin(a) * rb)));
  }
  const k = loop.length;
  for (let i = 0; i < n - 1; i++) {
    const inside = path[i].clone().lerp(path[i + 1], 0.5);
    const part = partAt(seg[i]);
    for (let j = 0; j < k; j++) t.quad(rings[i][j], rings[i][(j + 1) % k], rings[i + 1][(j + 1) % k], rings[i + 1][j], inside, part);
  }
  const tip = path[n - 1].clone().addScaledVector(T[n - 1], 0.006);
  const inside = path[n - 1].clone().addScaledVector(T[n - 1], -0.02);
  const part = partAt(nk);
  for (let j = 0; j < k; j++) t.add(rings[n - 1][j], rings[n - 1][(j + 1) % k], tip, inside, part);
}

// ---------------------------------------------------------------- build

export interface HumanMesh {
  geometry: THREE.BufferGeometry;
  parts: Part[]; // one per triangle
}

export function buildHuman(p: HumanParams): HumanMesh {
  const { seg: N, sub } = DETAIL[p.detail ?? "high"];
  const s = clamp(p.sex, 0, 1);
  const H = p.height;
  const w0 = clamp(p.weight, 0, 1) - 0.5;
  const wd = w0 > 0 ? w0 * 1.8 : w0; // heavier bodies change shape much more than slimmer ones
  const md = clamp(p.muscle, 0, 1) - 0.5;
  const age = clamp(p.age ?? 0.3, 0, 1) - 0.3;

  // blend tables (px -> fraction of height) -> metres
  const blendRow = (i: number) => M_ROWS[i].map((v, j) => (j === 0 ? lerp(v, F_ROWS[i][j], s) : lerp(v / M_H, F_ROWS[i][j] / F_H, s) * H)) as Row;
  const blendPt = (a: Pt[], b: Pt[], i: number) => a[i].map((v, j) => (j === 0 ? lerp(v, b[i][j], s) * H : lerp(v / M_H, b[i][j] / F_H, s) * H)) as Pt;

  // ---- torso rows + body-type modifiers ----
  // per row: [rx gain from weight, rx from muscle, rz from weight, rz from muscle]
  const MOD: [number, number, number, number][] = [
    [0.5, 0.05, 0.5, 0.05], [0.5, 0.05, 0.6, 0.08], [0.55, 0.0, 0.8, 0.0], [0.75, -0.06, 1.0, 0.0], [0.5, 0.1, 0.6, 0.12],
    [0.35, 0.3, 0.45, 0.35], [0.15, 0.35, 0.25, 0.3], [0.15, 0.45, 0.2, 0.3], [0.35, 0.4, 0.35, 0.35], [0.3, 0.3, 0.3, 0.3],
    [0.25, 0.05, 0.2, 0.0], [0.12, 0.05, 0.1, 0.0], [0.05, 0, 0.05, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0],
  ];
  const rows = M_ROWS.map((_, i) => {
    const [f, rx, rz, z] = blendRow(i);
    const [wx, mx, wz, mz] = MOD[i];
    const belly = i >= 2 && i <= 4 && wd > 0 ? wd * wd * 0.35 * rz : 0;
    const ageSag = i === 3 || i === 2 ? Math.max(0, age) * 0.06 * rz : 0;
    return {
      y: f * H,
      rx: rx * (1 + wd * wx + md * mx) * (i === 3 ? 1 + Math.max(0, age) * 0.08 : 1),
      rz: rz * (1 + wd * wz + md * mz),
      z: z + belly + ageSag - (i === 7 ? Math.max(0, age) * 0.01 * H : 0),
      n: ROW_N[i],
      ears: i === 12 ? lerp(15, 12, s) / M_H * H : 0,
      nose: i === 12 ? lerp(7, 6, s) / M_H * H : 0,
      lobes: i === SOCKET_BOTTOM ? (lerp(4, 13, s) * (1 + wd * 0.8) + md * 6 * (1 - s)) / M_H * H : i === SOCKET_BOTTOM - 1 ? lerp(1, 5, s) / M_H * H : 0,
      seat: i === 1 ? (lerp(4, 8, s) * (1 + wd)) / M_H * H : 0,
    };
  });

  // subdivide rows (Catmull-Rom) for more detail
  const K = (i: number) => rows[clamp(i, 0, rows.length - 1)];
  const R: typeof rows = [];
  for (let i = 0; i < rows.length - 1; i++) {
    R.push(rows[i]);
    for (let j = 1; j < sub; j++) {
      const u = j / sub;
      const [a, b, c, d] = [K(i - 1), K(i), K(i + 1), K(i + 2)];
      const num = (fn: (r: (typeof rows)[0]) => number) => cr(fn(a), fn(b), fn(c), fn(d), u);
      R.push({
        y: lerp(b.y, c.y, u), rx: Math.max(0.005, num((r) => r.rx)), rz: Math.max(0.005, num((r) => r.rz)), z: num((r) => r.z),
        n: lerp(b.n, c.n, u), ears: (b.ears + c.ears) * 0.3, nose: (b.nose + c.nose) * 0.3, lobes: lerp(b.lobes, c.lobes, u), seat: lerp(b.seat, c.seat, u),
      });
    }
  }
  R.push(rows[rows.length - 1]);
  const topF = lerp(TOP.M[0], TOP.F[0], s) * H, topZ = lerp(TOP.M[1] / M_H, TOP.F[1] / F_H, s) * H;
  const top = V(0, topF, topZ);

  const ringV = R.map((r) =>
    Array.from({ length: N }, (_, k) => {
      const a = (k / N) * Math.PI * 2; // 0 = front (+z), PI/2 = left (+x)
      const e = 2 / r.n;
      const sn = Math.sin(a), cs = Math.cos(a);
      let x = r.rx * spow(sn, e);
      let z = r.rz * spow(cs, e) + r.z;
      if (r.ears) x += Math.sign(x) * r.ears * Math.max(0, 1 - Math.abs(cs) / 0.3);
      if (r.nose && cs > 0) z += r.nose * Math.pow(cs, 40);
      // two chest lobes either side of the sternum (pecs / bust)
      if (r.lobes && cs > 0) z += r.lobes * Math.exp(-(((Math.abs(a > Math.PI ? a - 2 * Math.PI : a) - 0.55) / 0.35) ** 2));
      if (r.seat && cs < 0) z -= r.seat * Math.exp(-(((Math.abs(a - Math.PI) - 0.6) / 0.45) ** 2));
      return V(x, r.y, z);
    })
  );

  const t = new Tris();
  const RA = SOCKET_BOTTOM * sub, RS = SOCKET_TOP * sub;
  const c0 = Math.round(N / 8), c1 = N / 2 - c0;
  const inSocket = (k: number) => (k >= c0 && k < c1) || (k >= N - c1 && k < N - c0);
  for (let i = 0; i < R.length - 1; i++) {
    const inside = V(0, (R[i].y + R[i + 1].y) / 2, (R[i].z + R[i + 1].z) / 2);
    const part: Part = i >= NECKLINE * sub ? "skin" : "suit";
    for (let k = 0; k < N; k++) {
      if (i >= RA && i < RS && inSocket(k)) continue;
      const k2 = (k + 1) % N;
      t.quad(ringV[i + 1][k], ringV[i + 1][k2], ringV[i][k2], ringV[i][k], inside, part);
    }
  }
  const last = ringV[ringV.length - 1];
  for (let k = 0; k < N; k++) t.add(last[k], last[(k + 1) % N], top, V(0, topF - 0.05, topZ), "skin");

  // ---- legs: each from its own full hip loop, sharing the crotch edge ----
  const R0 = ringV[0], r0 = rows[0];
  const h = N / 2;
  const yC = r0.y - 0.02 * H;
  const Cf = V(0, yC, r0.z + r0.rz * 0.45), Cb = V(0, yC, r0.z - r0.rz * 0.55);
  const thighW = 1 + wd * 0.65 + md * 0.15, calfW = 1 + wd * 0.4 + md * 0.2;
  for (const side of [1, -1]) {
    const half = side > 0 ? R0.slice(0, h + 1) : [R0[0], ...R0.slice(h).reverse()];
    const loop = [...half, Cb, Cf];
    const c = loop.reduce((acc, v) => acc.add(v), V(0, 0, 0)).divideScalar(loop.length);
    const keys: V3[] = [c], radii: [number, number][] = [];
    for (let i = 0; i < M_LEG.length; i++) {
      const [y, x, z, rx, rz] = blendPt(M_LEG, F_LEG, i);
      const g = i < 5 ? thighW : calfW;
      const spread = Math.max(0, rx * (g - 1)) * 0.7; // keep the thigh gap when legs get heavier
      keys.push(V(side * (x + spread), y, z));
      radii.push([rx * g, rz * g]);
    }
    for (let i = 0; i < M_FOOT.length; i++) {
      const [y, x, z, w, hh] = blendPt(M_FOOT, F_FOOT, i);
      keys.push(V(side * x, y, z));
      radii.push([w * (1 + wd * 0.15), hh]);
    }
    sweep(t, loop, keys, radii, sub, (seg) => (seg >= LEG_ANKLE + 1 ? "skin" : "suit"));
  }

  // ---- arms from the shoulder sockets ----
  const shoulderGrow = rows[SOCKET_TOP].rx - blendRow(SOCKET_TOP)[1];
  for (const side of [1, -1]) {
    const cols = side > 0 ? Array.from({ length: c1 - c0 + 1 }, (_, i) => c0 + i) : Array.from({ length: c1 - c0 + 1 }, (_, i) => N - c1 + i);
    const down = Array.from({ length: RS - RA - 1 }, (_, i) => RS - 1 - i);
    const loop = [
      ...cols.map((k) => ringV[RS][k % N]),
      ...down.map((r) => ringV[r][cols[cols.length - 1] % N]),
      ...[...cols].reverse().map((k) => ringV[RA][k % N]),
      ...[...down].reverse().map((r) => ringV[r][cols[0] % N]),
    ];
    const c = loop.reduce((acc, v) => acc.add(v), V(0, 0, 0)).divideScalar(loop.length);
    const keys: V3[] = [c], radii: [number, number][] = [];
    for (let i = 0; i < M_ARM.length; i++) {
      const [y, x, z, rx, rz] = blendPt(M_ARM, F_ARM, i);
      const g = i <= 1 ? 1 + wd * 0.6 + md * 0.65 : i <= 3 ? 1 + wd * 0.45 + md * 0.45 : 1 + wd * 0.15 + md * 0.1;
      keys.push(V(side * (x + shoulderGrow + Math.max(0, rx * (g - 1)) * 0.6), y, z));
      radii.push([rx * g, rz * g]);
    }
    sweep(t, loop, keys, radii, sub, (seg) => (seg >= ARM_WRIST + 1 ? "skin" : "suit"));
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(t.pos, 3));
  g.computeVertexNormals();
  return { geometry: g, parts: t.part };
}

/**
 * Unlit, faked light baked into vertex colours: each region's colour gets a
 * soft top-light gradient plus a small per-facet term, low contrast.
 */
export function paintHuman(m: HumanMesh, partial: Partial<Record<Part, string>> & { suit: string; skin: string }, contrast = 0.5) {
  const colors: Record<Part, string> = { eye: "#2a1d18", brow: "#3a2a22", ...partial };
  const g = m.geometry;
  const pos = g.attributes.position;
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  const col = new Float32Array(pos.count * 3);
  const L = V(-0.35, 1, 0.6).normalize();
  const a = V(0, 0, 0), b = V(0, 0, 0), c = V(0, 0, 0), n = V(0, 0, 0), ab = V(0, 0, 0);
  const ramps = Object.fromEntries(
    (Object.keys(colors) as Part[]).map((k) => [k, [new THREE.Color(colors[k]).offsetHSL(-0.02, 0.03, -0.16 * contrast), new THREE.Color(colors[k]).offsetHSL(0.01, 0, 0.08 * contrast)]])
  ) as Record<Part, [THREE.Color, THREE.Color]>;
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    c.fromBufferAttribute(pos, i + 2);
    n.subVectors(c, b).cross(ab.subVectors(a, b)).normalize();
    const ty = ((a.y + b.y + c.y) / 3 - bb.min.y) / (bb.max.y - bb.min.y);
    const v = clamp(0.3 + 0.35 * ty + 0.45 * n.dot(L), 0, 1);
    const [lo, hi] = ramps[m.parts[i / 3]];
    tmp.copy(lo).lerp(hi, v);
    for (let j = 0; j < 3; j++) col.set([tmp.r, tmp.g, tmp.b], (i + j) * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
}
