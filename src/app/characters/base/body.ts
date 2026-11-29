import * as THREE from "three";

/**
 * Unclothed base body as ONE continuous low-poly mesh.
 *
 * Topology (like a hand-built low-poly character):
 *  - torso, neck and head are a single stack of rings with N vertices each
 *  - each leg is swept from a loop made of the hip ring's own vertices plus
 *    one crotch vertex, so legs grow out of the pelvis (no seams, thigh gap)
 *  - each arm is swept from a socket loop cut out of the chest/shoulder rings
 *  - hands and feet are the ends of the same sweeps
 */
export interface BodyParams {
  frame: number; // 0 masculine .. 1 feminine
  weight: number; // 0 slim .. 1 heavy
  muscle: number; // 0 .. 1
  heads: number; // total height in head-heights (7.5 realistic, 5 stylised, 3.5 chibi)
  height: number; // metres
  legs: number; // 0 short .. 1 long (leg share of body)
  seg: number; // vertices per torso ring (16 or 24)
  armAngle?: number; // A-pose angle from vertical (radians)
}

type V3 = THREE.Vector3;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const lerp = THREE.MathUtils.lerp;
const clamp = THREE.MathUtils.clamp;
const spow = (v: number, e: number) => Math.sign(v) * Math.pow(Math.abs(v), e);

interface Ring { y: number; rx: number; rz: number; z?: number; n?: number; mod?: (a: number) => number }

/** Triangles are collected with an "inside" point so they can be turned to face outwards. */
class Tris {
  pos: number[] = [];
  add(a: V3, b: V3, c: V3, inside: V3) {
    const n = c.clone().sub(b).cross(a.clone().sub(b));
    const cen = a.clone().add(b).add(c).divideScalar(3);
    const flip = n.dot(cen.sub(inside)) < 0;
    const [p, q, r] = flip ? [a, c, b] : [a, b, c];
    this.pos.push(p.x, p.y, p.z, q.x, q.y, q.z, r.x, r.y, r.z);
  }
  quad(a: V3, b: V3, c: V3, d: V3, inside: V3) {
    // a-b on one ring, d-c on the next (a above d)
    this.add(a, b, c, inside);
    this.add(a, c, d, inside);
  }
}

/** Sweep a tube from an existing loop of vertices along a path (parallel-transport frames). */
function sweep(t: Tris, loop: V3[], path: V3[], radii: [number, number][], capTip = true) {
  const n = path.length;
  const T: V3[] = path.map((_, i) => path[Math.min(n - 1, i + 1)].clone().sub(path[Math.max(0, i - 1)]).normalize());
  // initial normal: forward (+z) projected off the tangent
  let N = V(0, 0, 1).sub(T[0].clone().multiplyScalar(T[0].z));
  if (N.lengthSq() < 1e-6) N = V(0, 1, 0);
  N.normalize();
  const Ns: V3[] = [N.clone()];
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
    for (let j = 0; j < k; j++) {
      const j2 = (j + 1) % k;
      t.quad(rings[i][j], rings[i][j2], rings[i + 1][j2], rings[i + 1][j], inside);
    }
  }
  if (capTip) {
    const tip = path[n - 1].clone().addScaledVector(T[n - 1], 0.012);
    const inside = path[n - 1].clone().addScaledVector(T[n - 1], -0.02);
    for (let j = 0; j < k; j++) t.add(rings[n - 1][j], rings[n - 1][(j + 1) % k], tip, inside);
  }
}

export function buildBody(p: BodyParams): THREE.BufferGeometry {
  const N = p.seg;
  const f = p.frame, w = p.weight, m = p.muscle, mf = 1 - f;
  const H = p.height;
  const headH = H / p.heads;
  const hs = headH / 0.235; // head scale vs a realistic adult head
  const chinY = H - headH;
  const neckLen = 0.06 * Math.min(1, p.heads / 7.5) * (H / 1.75);
  const shoulderY = chinY - neckLen;
  const legShare = 0.585 + 0.08 * (p.legs - 0.5) - 0.06 * clamp((7 - p.heads) / 3.5, 0, 1);
  const crotchY = shoulderY * legShare;
  const torsoH = shoulderY - crotchY;
  const ws = Math.pow(shoulderY / 1.45, 0.55); // widths shrink gently on small bodies

  // ---- widths (half-widths rx, half-depths rz) ----
  const shoulder = (0.19 - 0.022 * f + 0.03 * m + 0.022 * w) * ws;
  const armpit = (0.158 - 0.012 * f + 0.022 * m + 0.045 * w) * ws;
  const bustW = (0.148 - 0.006 * f + 0.014 * m + 0.055 * w) * ws;
  const under = (0.138 - 0.014 * f + 0.008 * m + 0.06 * w) * ws;
  const waist = (0.128 - 0.018 * f + 0.004 * m + 0.085 * w) * ws;
  const hip = (0.152 + 0.036 * f + 0.062 * w) * ws;
  const thighR = (0.078 + 0.012 * f + 0.034 * w + 0.01 * m) * ws;
  const neckR = (0.05 + 0.012 * m - 0.007 * f + 0.008 * w) * ws;
  const armR = (0.05 + 0.02 * m + 0.026 * w - 0.005 * f) * ws;
  const legX = Math.max(hip * 0.55, thighR + 0.016 * ws);
  const bust = clamp((f - 0.3) / 0.7, 0, 1) * (0.03 + 0.03 * w) * ws;

  // ---- vertical landmarks ----
  const y = (t: number) => crotchY + torsoH * t;
  const front = (a: number, c: number, wdt: number) => Math.exp(-(((Math.abs(a) - c) / wdt) ** 2)); // a in -PI..PI, 0 = front
  const back = (a: number) => Math.max(0, -Math.cos(a));
  const fronty = (a: number) => Math.max(0, Math.cos(a));

  const rings: Ring[] = [
    { y: y(0.0), rx: hip * 0.93, rz: (0.112 + 0.03 * w + 0.02 * f) * ws, n: 2.3, mod: (a) => 0.018 * f * back(a) * ws },
    { y: y(0.13), rx: hip, rz: (0.118 + 0.035 * w + 0.022 * f) * ws, n: 2.3, mod: (a) => (0.012 + 0.02 * f) * back(a) ** 2 * ws },
    { y: y(0.36), rx: waist, rz: (0.098 + 0.07 * w) * ws, n: 2.2, mod: (a) => 0.035 * w * w * fronty(a) ** 2 * ws },
    { y: y(0.56), rx: under, rz: (0.104 + 0.045 * w + 0.01 * m) * ws, n: 2.3 },
    { y: y(0.68), rx: bustW, rz: (0.108 + 0.035 * w + 0.016 * m) * ws, n: 2.4, mod: (a) => bust * front(a, 0.45, 0.32) + 0.012 * m * fronty(a) * ws },
    { y: y(0.82), rx: armpit, rz: (0.104 + 0.03 * w + 0.016 * m) * ws, n: 2.5, mod: (a) => bust * 0.35 * front(a, 0.45, 0.3) },
    { y: y(0.97), rx: shoulder, rz: (0.082 + 0.012 * m + 0.012 * w) * ws, n: 3.0 },
    { y: shoulderY + 0.035 * ws, rx: neckR * 1.45, rz: neckR * 1.25, z: -0.006 },
    { y: chinY - 0.012 * hs, rx: neckR, rz: neckR * 1.05, z: -0.004 * hs },
    // head
    { y: chinY + 0.004 * hs, rx: 0.062 * hs, rz: 0.07 * hs, z: 0.03 * hs, n: 2.2 },
    { y: chinY + 0.05 * hs, rx: (0.074 + 0.006 * mf) * hs, rz: 0.092 * hs, z: 0.014 * hs, n: 2.3 },
    { y: chinY + 0.105 * hs, rx: 0.088 * hs, rz: 0.104 * hs, z: 0.006 * hs, n: 2.4, mod: (a) => 0.016 * hs * front(a, 0, 0.18) },
    { y: chinY + 0.155 * hs, rx: 0.09 * hs, rz: 0.106 * hs, z: 0.0, n: 2.3 },
    { y: chinY + 0.208 * hs, rx: 0.07 * hs, rz: 0.086 * hs, z: -0.01 * hs, n: 2.2 },
  ];
  const top = V(0, chinY + 0.236 * hs, -0.012 * hs);

  const ringV: V3[][] = rings.map((r) =>
    Array.from({ length: N }, (_, k) => {
      const a = (k / N) * Math.PI * 2; // 0 = front, PI/2 = left (+x)
      const aa = a > Math.PI ? a - Math.PI * 2 : a;
      const e = 2 / (r.n ?? 2);
      const x = r.rx * spow(Math.sin(a), e);
      let z = r.rz * spow(Math.cos(a), e) + (r.z ?? 0);
      if (r.mod) z += Math.sign(Math.cos(a)) * r.mod(aa);
      return V(x, r.y, z);
    })
  );

  const t = new Tris();
  // ---- shoulder sockets: hole between armpit ring (5) and shoulder ring (6) ----
  const RA = 5, RS = 6;
  const c0 = Math.round(N / 8), c1 = N / 2 - c0;
  const inSocket = (col: number) => (col >= c0 && col < c1) || (col >= N - c1 && col < N - c0);
  for (let i = 0; i < rings.length - 1; i++) {
    const inside = V(0, (rings[i].y + rings[i + 1].y) / 2, 0);
    for (let k = 0; k < N; k++) {
      if (i === RA && inSocket(k)) continue;
      const k2 = (k + 1) % N;
      t.quad(ringV[i + 1][k], ringV[i + 1][k2], ringV[i][k2], ringV[i][k], inside);
    }
  }
  const last = ringV[ringV.length - 1];
  for (let k = 0; k < N; k++) t.add(last[k], last[(k + 1) % N], top, V(0, top.y - 0.05, 0));

  // ---- crotch + legs ----
  const R0 = ringV[0];
  const crotchY2 = rings[0].y - 0.03 * ws;
  const CL = V(legX - thighR * 0.78, crotchY2, 0), CR = V(-CL.x, crotchY2, 0);
  const h = N / 2;
  const ins = V(0, rings[0].y + 0.05, 0);
  t.add(R0[0], R0[1], CL, ins);
  t.add(R0[0], CL, CR, ins);
  t.add(R0[0], CR, R0[N - 1], ins);
  t.add(R0[h], CL, R0[h - 1], ins);
  t.add(R0[h], CR, CL, ins);
  t.add(R0[h], R0[h + 1], CR, ins);

  const kneeY = crotchY * 0.5 + 0.02 * ws;
  const ankleY = 0.085 * ws;
  for (const s of [1, -1]) {
    const loop = s > 0 ? [...R0.slice(1, h), CL] : [...R0.slice(h + 1), CR];
    const c = loop.reduce((acc, v) => acc.add(v), V(0, 0, 0)).divideScalar(loop.length);
    const lx = s * legX;
    const path = [
      c,
      V(lx * 0.95, crotchY - 0.07 * ws, 0.0),
      V(lx * 0.97, lerp(crotchY, kneeY, 0.55), 0.008),
      V(lx * 0.93, kneeY, 0.016),
      V(lx * 0.91, kneeY - (kneeY - ankleY) * 0.32, -0.006),
      V(lx * 0.9, ankleY + 0.015, -0.012),
      V(lx * 0.9, 0.045 * ws, 0.02 * ws),
      V(lx * 0.92, 0.036 * ws, 0.085 * ws),
      V(lx * 0.94, 0.026 * ws, 0.16 * ws),
    ];
    const tr = thighR;
    sweep(t, loop, path, [
      [tr * 0.97, tr * 1.04],
      [tr * 0.84, tr * 0.88],
      [tr * 0.6, tr * 0.62],
      [tr * 0.6, tr * 0.7],
      [tr * 0.4, tr * 0.44],
      [0.042 * ws, 0.044 * ws],
      [0.046 * ws, 0.034 * ws],
      [0.042 * ws, 0.022 * ws],
    ]);
  }

  // ---- arms from the shoulder sockets ----
  const alpha = p.armAngle ?? 0.42;
  const upper = torsoH * 0.48, fore = torsoH * 0.42, hand = torsoH * 0.28;
  for (const s of [1, -1]) {
    const RAv = ringV[RA], RSv = ringV[RS];
    const cols = s > 0 ? Array.from({ length: c1 - c0 + 1 }, (_, i) => c0 + i) : Array.from({ length: c1 - c0 + 1 }, (_, i) => N - c1 + i);
    // closed loop: shoulder ring front..back, then armpit ring back..front
    const loopFixed = [...cols.map((k) => RSv[k % N]), ...[...cols].reverse().map((k) => RAv[k % N])];
    const c = loopFixed.reduce((acc, v) => acc.add(v), V(0, 0, 0)).divideScalar(loopFixed.length);
    const dir = V(s * Math.sin(alpha), -Math.cos(alpha), 0);
    const sh = c.clone().add(V(s * armR * 0.9, -0.02 * ws, 0));
    const el = sh.clone().addScaledVector(dir, upper).add(V(0, 0, -0.012));
    const wr = el.clone().addScaledVector(dir, fore).add(V(0, 0, 0.02));
    const hdir = wr.clone().sub(el).normalize();
    sweep(t, loopFixed, [
      c,
      sh,
      sh.clone().lerp(el, 0.45),
      el,
      el.clone().lerp(wr, 0.4),
      wr,
      wr.clone().addScaledVector(hdir, hand * 0.45),
      wr.clone().addScaledVector(hdir, hand * 0.9),
    ], [
      [armR * 1.12, armR * 1.12],
      [armR * 0.98, armR * 0.98],
      [armR * 0.74, armR * 0.76],
      [armR * 0.82, armR * 0.8],
      [armR * 0.5, armR * 0.62],
      [0.02 * ws, 0.048 * ws],
      [0.016 * ws, 0.036 * ws],
    ]);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(t.pos, 3));
  g.computeVertexNormals();
  return g;
}

/** Gradient shading baked into vertex colours: light on top, darker below, plus a small facet term. */
export function shadeBody(g: THREE.BufferGeometry, base: string, contrast = 0.5) {
  const pos = g.attributes.position;
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  const col = new Float32Array(pos.count * 3);
  const top = new THREE.Color(base).offsetHSL(0.015, 0.02, 0.1 * contrast);
  const bot = new THREE.Color(base).offsetHSL(-0.035, 0.05, -0.26 * contrast);
  const L = V(-0.35, 1, 0.55).normalize();
  const a = V(0, 0, 0), b = V(0, 0, 0), c = V(0, 0, 0), n = V(0, 0, 0), ab = V(0, 0, 0);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    c.fromBufferAttribute(pos, i + 2);
    n.subVectors(c, b).cross(ab.subVectors(a, b)).normalize();
    const ty = ((a.y + b.y + c.y) / 3 - bb.min.y) / (bb.max.y - bb.min.y);
    const v = clamp(0.2 + 0.5 * ty + 0.42 * n.dot(L), 0, 1);
    tmp.copy(bot).lerp(top, v);
    for (let j = 0; j < 3; j++) col.set([tmp.r, tmp.g, tmp.b], (i + j) * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
}
