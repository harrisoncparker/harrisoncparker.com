import * as THREE from "three";

/**
 * Stylised male base, built as ONE mesh from a front-view drawing:
 * ~5.3 heads tall, big round head with ears, thin neck, sloping shoulders
 * that run into the arms, boxy torso, long thin legs set apart.
 *
 * Topology: torso + neck + head are one stack of N-vertex rings.
 * Arms are swept out of a socket cut in the chest/shoulder rings, legs out
 * of the hip ring plus one crotch vertex, so every limb shares vertices
 * with the body. Hands and feet are the ends of those same sweeps.
 */
export interface SimpleParams {
  seg: 12 | 16; // vertices per body ring
}

type V3 = THREE.Vector3;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const spow = (v: number, e: number) => Math.sign(v) * Math.pow(Math.abs(v), e);

interface Ring { y: number; rx: number; rz: number; z?: number; n?: number; side?: number }

export class Tris {
  pos: number[] = [];
  add(a: V3, b: V3, c: V3, inside: V3) {
    const n = c.clone().sub(b).cross(a.clone().sub(b));
    const cen = a.clone().add(b).add(c).divideScalar(3);
    const [p, q, r] = n.dot(cen.sub(inside)) < 0 ? [a, c, b] : [a, b, c];
    this.pos.push(p.x, p.y, p.z, q.x, q.y, q.z, r.x, r.y, r.z);
  }
  quad(a: V3, b: V3, c: V3, d: V3, inside: V3) {
    this.add(a, b, c, inside);
    this.add(a, c, d, inside);
  }
}

/** Sweep a tube out of an existing loop of body vertices, along a path. */
export function sweep(t: Tris, loop: V3[], path: V3[], radii: [number, number][]) {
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
    for (let j = 0; j < k; j++) t.quad(rings[i][j], rings[i][(j + 1) % k], rings[i + 1][(j + 1) % k], rings[i + 1][j], inside);
  }
  const tip = path[n - 1].clone().addScaledVector(T[n - 1], 0.008);
  const inside = path[n - 1].clone().addScaledVector(T[n - 1], -0.02);
  for (let j = 0; j < k; j++) t.add(rings[n - 1][j], rings[n - 1][(j + 1) % k], tip, inside);
}

export function buildSimpleMale(p: SimpleParams = { seg: 12 }): THREE.BufferGeometry {
  const N = p.seg;
  // Measured from the drawing (1 px = 1.25 mm, feet at y = 0, 1.6 m tall).
  const rings: Ring[] = [
    { y: 0.63, rx: 0.148, rz: 0.084, n: 2.4 }, // 0 hip bottom (legs grow from here)
    { y: 0.73, rx: 0.156, rz: 0.09, n: 2.5 }, // 1 hips (a little wider than the chest)
    { y: 0.88, rx: 0.132, rz: 0.084, n: 2.4 }, // 2 waist
    { y: 1.03, rx: 0.128, rz: 0.09, n: 2.5 }, // 3 chest
    { y: 1.14, rx: 0.132, rz: 0.088, n: 2.6 }, // 4 armpit
    { y: 1.225, rx: 0.138, rz: 0.074, n: 2.4 }, // 5 shoulder top
    { y: 1.272, rx: 0.048, rz: 0.042, z: -0.004 }, // 6 neck base (shoulders slope up to it)
    { y: 1.308, rx: 0.03, rz: 0.03, z: -0.004 }, // 7 thin neck
    { y: 1.312, rx: 0.072, rz: 0.072, z: 0.01 }, // 8 under the jaw
    { y: 1.35, rx: 0.138, rz: 0.124, z: 0.012, n: 2.2, side: 0.014 }, // 9 jaw (ears start)
    { y: 1.41, rx: 0.164, rz: 0.145, z: 0.006, n: 2.2, side: 0.028 }, // 10 cheeks (ears)
    { y: 1.49, rx: 0.162, rz: 0.146, n: 2.1 }, // 11 temples
    { y: 1.552, rx: 0.126, rz: 0.116, z: -0.004 }, // 12 upper skull
    { y: 1.588, rx: 0.062, rz: 0.058, z: -0.008 }, // 13 crown
  ];
  const top = V(0, 1.6, -0.01);

  const ringV = rings.map((r) =>
    Array.from({ length: N }, (_, k) => {
      const a = (k / N) * Math.PI * 2; // 0 = front, PI/2 = left (+x)
      const e = 2 / (r.n ?? 2);
      let x = r.rx * spow(Math.sin(a), e);
      const z = r.rz * spow(Math.cos(a), e) + (r.z ?? 0);
      // ears: push only the vertices that face straight out to the sides
      if (r.side && Math.abs(Math.cos(a)) < 0.2) x += Math.sign(x) * r.side;
      return V(x, r.y, z);
    })
  );

  const t = new Tris();
  const RA = 4, RS = 5; // arm socket between armpit and shoulder rings
  const c0 = Math.round(N / 8), c1 = N / 2 - c0;
  const inSocket = (k: number) => (k >= c0 && k < c1) || (k >= N - c1 && k < N - c0);
  for (let i = 0; i < rings.length - 1; i++) {
    const inside = V(0, (rings[i].y + rings[i + 1].y) / 2, 0);
    for (let k = 0; k < N; k++) {
      if (i === RA && inSocket(k)) continue;
      const k2 = (k + 1) % N;
      t.quad(ringV[i + 1][k], ringV[i + 1][k2], ringV[i][k2], ringV[i][k], inside);
    }
  }
  const last = ringV[ringV.length - 1];
  for (let k = 0; k < N; k++) t.add(last[k], last[(k + 1) % N], top, V(0, 1.55, 0));

  // ---- crotch + legs (set apart, splaying out to the feet) ----
  const R0 = ringV[0];
  const h = N / 2;
  const CL = V(0.074, 0.6, 0), CR = V(-0.074, 0.6, 0);
  const ins = V(0, 0.68, 0);
  t.add(R0[0], R0[1], CL, ins);
  t.add(R0[0], CL, CR, ins);
  t.add(R0[0], CR, R0[N - 1], ins);
  t.add(R0[h], CL, R0[h - 1], ins);
  t.add(R0[h], CR, CL, ins);
  t.add(R0[h], R0[h + 1], CR, ins);
  for (const s of [1, -1]) {
    const loop = s > 0 ? [...R0.slice(1, h), CL] : [...R0.slice(h + 1), CR];
    const c = loop.reduce((acc, v) => acc.add(v), V(0, 0, 0)).divideScalar(loop.length);
    sweep(t, loop, [
      c,
      V(s * 0.108, 0.55, 0.0),
      V(s * 0.15, 0.34, 0.006),
      V(s * 0.17, 0.2, -0.004),
      V(s * 0.19, 0.07, -0.008),
      V(s * 0.196, 0.034, 0.03),
      V(s * 0.206, 0.026, 0.09),
      V(s * 0.214, 0.02, 0.135),
    ], [
      [0.048, 0.052],
      [0.036, 0.038],
      [0.034, 0.038],
      [0.023, 0.026],
      [0.03, 0.026],
      [0.034, 0.022],
      [0.026, 0.014],
    ]);
  }

  // ---- arms: grow out of the shoulder socket, hang close, reach the crotch ----
  for (const s of [1, -1]) {
    const cols = s > 0 ? Array.from({ length: c1 - c0 + 1 }, (_, i) => c0 + i) : Array.from({ length: c1 - c0 + 1 }, (_, i) => N - c1 + i);
    const loop = [...cols.map((k) => ringV[RS][k % N]), ...[...cols].reverse().map((k) => ringV[RA][k % N])];
    const c = loop.reduce((acc, v) => acc.add(v), V(0, 0, 0)).divideScalar(loop.length);
    sweep(t, loop, [
      c,
      V(s * 0.168, 1.15, 0.0),
      V(s * 0.198, 1.02, -0.004),
      V(s * 0.232, 0.88, -0.008),
      V(s * 0.262, 0.76, 0.004),
      V(s * 0.288, 0.66, 0.012),
      V(s * 0.298, 0.615, 0.014),
      V(s * 0.305, 0.575, 0.014),
    ], [
      [0.033, 0.034],
      [0.03, 0.03],
      [0.027, 0.028],
      [0.026, 0.026],
      [0.021, 0.022],
      [0.016, 0.03],
      [0.012, 0.022],
    ]);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(t.pos, 3));
  g.computeVertexNormals();
  return g;
}
