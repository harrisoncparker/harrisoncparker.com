import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { paintGeometry, Slot } from "./palette";
import type { BrowStyle, EyeStyle, MouthStyle } from "./face";

export const HAIR_STYLES = ["bald", "buzz", "short", "long", "ponytail", "curly", "bun", "mohawk", "locs"] as const;
export const TOPS = ["jumpsuit", "jacket", "armour", "tank", "coat", "hoodie"] as const;
export const BOTTOMS = ["pants", "cargo", "skirt", "shorts", "leggings"] as const;
export const SHOES = ["boots", "mag-boots", "sneakers"] as const;
export const NOSE_STYLES = ["button", "wedge", "round", "long"] as const;
export const ACCESSORIES = ["visor", "headset", "jetpack", "pauldron", "belt", "gloves", "collar"] as const;

export type HairStyle = (typeof HAIR_STYLES)[number];
export type Top = (typeof TOPS)[number];
export type Bottom = (typeof BOTTOMS)[number];
export type Shoe = (typeof SHOES)[number];
export type NoseStyle = (typeof NOSE_STYLES)[number];
export type Accessory = (typeof ACCESSORIES)[number];

export interface CharacterParams {
  frame: number; // 0 = masculine, 1 = feminine
  weight: number; // 0 slim .. 1 heavy
  muscle: number; // 0 .. 1
  height: number; // 0 short .. 1 tall
  jaw: number; // 0 narrow .. 1 wide
  nose: number; // 0 narrow .. 1 wide
  lips: number; // 0 thin .. 1 full
  eyes: number; // 0 small .. 1 large
  brow: number; // 0 light .. 1 heavy
  eyeStyle: EyeStyle;
  browStyle: BrowStyle;
  mouthStyle: MouthStyle;
  noseStyle: NoseStyle;
  hair: HairStyle;
  top: Top;
  bottom: Bottom;
  shoes: Shoe;
  accessories: Accessory[];
}

export interface Materials {
  body: THREE.Material;
  eye: THREE.Material;
  brow: THREE.Material;
  mouth: THREE.Material;
}

type V3 = THREE.Vector3;
type Profile = [number, number][];
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const lerp = THREE.MathUtils.lerp;
const clamp = THREE.MathUtils.clamp;

// ---------------------------------------------------------------- helpers

function radiusAt(profile: Profile, y: number) {
  if (y <= profile[0][1]) return profile[0][0];
  for (let i = 0; i < profile.length - 1; i++) {
    const [r0, y0] = profile[i];
    const [r1, y1] = profile[i + 1];
    if (y >= y0 && y <= y1) return lerp(r0, r1, (y - y0) / (y1 - y0 || 1));
  }
  return profile[profile.length - 1][0];
}

/** z of the front of an n-sided lathe (flat face forward) at x for radius r. */
function polyFrontZ(x: number, r: number, seg: number) {
  const front: [number, number][] = [];
  for (let i = 0; i < seg; i++) {
    const a = Math.PI / seg + (i * 2 * Math.PI) / seg;
    const vx = r * Math.sin(a), vz = r * Math.cos(a);
    if (vz > -1e-6) front.push([vx, vz]);
  }
  front.sort((p, q) => p[0] - q[0]);
  const cx = clamp(x, front[0][0], front[front.length - 1][0]);
  for (let i = 0; i < front.length - 1; i++) {
    const [x0, z0] = front[i];
    const [x1, z1] = front[i + 1];
    if (cx >= x0 && cx <= x1) return lerp(z0, z1, (cx - x0) / (x1 - x0 || 1));
  }
  return r * Math.cos(Math.PI / seg);
}

/** Flip any triangle whose normal points towards its "inside" point. */
function orient(geo: THREE.BufferGeometry, inside: (c: V3) => V3) {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const a = V(0, 0, 0), b = V(0, 0, 0), c = V(0, 0, 0), n = V(0, 0, 0), t = V(0, 0, 0);
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    c.fromBufferAttribute(pos, i + 2);
    n.subVectors(c, b).cross(t.subVectors(a, b));
    const cen = a.clone().add(b).add(c).divideScalar(3);
    if (n.dot(cen.clone().sub(inside(cen))) < 0) {
      pos.setXYZ(i + 1, c.x, c.y, c.z);
      pos.setXYZ(i + 2, b.x, b.y, b.z);
    }
  }
  return geo;
}

/** Lathe around the y axis, depth-scaled on z, triangles facing out. */
function latheGeo(profile: Profile, seg: number, depth = 1, phiStart = Math.PI / seg, phiLen = Math.PI * 2) {
  const pts = profile.map(([r, y]) => new THREE.Vector2(Math.max(0.0001, r), y));
  const g = new THREE.LatheGeometry(pts, seg, phiStart, phiLen).toNonIndexed();
  g.scale(1, 1, depth);
  return orient(g, (c) => V(0, c.y, 0));
}

/**
 * One continuous low-poly tube through a chain of points (shoulder ->
 * elbow -> wrist). Rings are shared between segments, so limbs never
 * break apart; each segment can take its own palette slot.
 */
function tubeChain(points: V3[], radii: number[], seg = 6, flatten = 1) {
  const n = points.length;
  const rings: V3[][] = [];
  const tangents: V3[] = [];
  for (let i = 0; i < n; i++) {
    const t = points[Math.min(n - 1, i + 1)].clone().sub(points[Math.max(0, i - 1)]).normalize();
    tangents.push(t);
    let ref = V(0, 0, 1);
    if (Math.abs(t.dot(ref)) > 0.9) ref = V(1, 0, 0);
    const nrm = ref.clone().sub(t.clone().multiplyScalar(t.dot(ref))).normalize(); // forward
    const bin = t.clone().cross(nrm).normalize(); // sideways
    const ring: V3[] = [];
    for (let k = 0; k < seg; k++) {
      const a = Math.PI / 2 + ((k + 0.5) * 2 * Math.PI) / seg; // flat face forward
      ring.push(
        points[i].clone()
          .addScaledVector(bin, Math.cos(a) * radii[i])
          .addScaledVector(nrm, Math.sin(a) * radii[i] * flatten)
      );
    }
    rings.push(ring);
  }
  const segments: THREE.BufferGeometry[] = [];
  for (let i = 0; i < n - 1; i++) {
    const tri: number[] = [];
    const push = (...vs: V3[]) => vs.forEach((v) => tri.push(v.x, v.y, v.z));
    for (let k = 0; k < seg; k++) {
      const a = rings[i][k], b = rings[i][(k + 1) % seg], c = rings[i + 1][k], d = rings[i + 1][(k + 1) % seg];
      push(a, b, c, b, d, c);
    }
    if (i === 0) for (let k = 0; k < seg; k++) push(points[0], rings[0][k], rings[0][(k + 1) % seg]);
    if (i === n - 2) for (let k = 0; k < seg; k++) push(points[n - 1], rings[n - 1][k], rings[n - 1][(k + 1) % seg]);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(tri, 3));
    const p0 = points[i], p1 = points[i + 1];
    const axis = p1.clone().sub(p0);
    const len2 = axis.lengthSq();
    orient(g, (cen) => {
      // caps: inside point sits back inside the tube
      if (i === 0 && cen.distanceTo(p0) < radii[0] * 0.9) return p0.clone().addScaledVector(tangents[0], 0.01);
      if (i === n - 2 && cen.distanceTo(p1) < radii[n - 1] * 0.9) return p1.clone().addScaledVector(tangents[n - 1], -0.01);
      const t = clamp(cen.clone().sub(p0).dot(axis) / len2, 0, 1);
      return p0.clone().addScaledVector(axis, t);
    });
    segments.push(g);
  }
  return segments;
}

// ---------------------------------------------------------------- kit

class Kit {
  parts: THREE.BufferGeometry[] = [];
  group = new THREE.Group();

  /** Bake transform, paint fake light into UVs, store for merging. */
  add(geo: THREE.BufferGeometry, slot: Slot, o: { pos?: V3; rot?: THREE.Euler; quat?: THREE.Quaternion; scale?: V3; flat?: boolean; bias?: number } = {}) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    const q = o.quat ?? new THREE.Quaternion().setFromEuler(o.rot ?? new THREE.Euler());
    g.applyMatrix4(new THREE.Matrix4().compose(o.pos ?? V(0, 0, 0), q, o.scale ?? V(1, 1, 1)));
    for (const k of Object.keys(g.attributes)) if (k !== "position") g.deleteAttribute(k);
    this.parts.push(paintGeometry(g, slot, { flat: o.flat ?? slot === "accent", bias: o.bias }));
  }

  lathe(profile: Profile, slot: Slot, o: { depth?: number; pos?: V3; seg?: number; phiStart?: number; phiLen?: number; bias?: number } = {}) {
    const seg = o.seg ?? 8;
    this.add(latheGeo(profile, seg, o.depth ?? 1, o.phiStart ?? Math.PI / seg, o.phiLen), slot, { pos: o.pos, bias: o.bias });
  }

  chain(points: V3[], radii: number[], slots: Slot[], seg = 6, flatten = 1) {
    tubeChain(points, radii, seg, flatten).forEach((g, i) => this.add(g, slots[Math.min(i, slots.length - 1)]));
  }

  box(w: number, h: number, d: number, slot: Slot, pos: V3, rot?: THREE.Euler, bias?: number) {
    this.add(new THREE.BoxGeometry(w, h, d), slot, { pos, rot, bias });
  }

  build(mat: THREE.Material) {
    const merged = mergeGeometries(this.parts, false)!;
    const mesh = new THREE.Mesh(merged, mat);
    mesh.name = "body";
    this.group.add(mesh);
    this.parts.forEach((p) => p.dispose());
    return this.group;
  }
}

const bump = (y: number, c: number, w: number) => Math.exp(-(((y - c) / w) ** 2));

// ---------------------------------------------------------------- character

export function buildCharacter(p: CharacterParams, mats: Materials): THREE.Group {
  const k = new Kit();
  const f = p.frame, w = p.weight, m = p.muscle, mf = 1 - f;
  const has = (a: Accessory) => p.accessories.includes(a);

  // ---- proportions: exaggerated, readable silhouettes ----
  const shoulder = 0.185 + 0.055 * mf + 0.05 * m + 0.03 * w;
  const chest = 0.148 + 0.03 * mf + 0.07 * w + 0.03 * m;
  const waist = 0.11 + 0.15 * w + 0.012 * mf;
  const hip = 0.128 + 0.06 * f + 0.075 * w;
  const depth = 0.6 + 0.24 * w + 0.04 * m;
  const neckR = 0.044 + 0.016 * m + 0.008 * mf + 0.014 * w;
  const armR = 0.046 + 0.034 * w + 0.032 * m - 0.006 * f;
  const thighR = 0.076 + 0.06 * w + 0.016 * m + 0.014 * f;

  const yAnkle = 0.08, yKnee = 0.46, yCrotch = 0.8, yHip = 0.87, yWaist = 1.02, yChest = 1.2, yShoulder = 1.34, yNeck = 1.42;
  const hy = 1.575;

  // ---- slot assignment by outfit ----
  const top = p.top;
  const sTorso: Slot = top === "armour" ? "secondary" : "primary";
  const sUpper: Slot = top === "tank" ? "skin" : "primary";
  const sFore: Slot = top === "tank" || top === "armour" ? "skin" : "primary";
  const sHand: Slot = has("gloves") ? "dark" : "skin";
  const legSlot: Slot = top === "jumpsuit" ? "primary" : p.bottom === "leggings" ? "dark" : "secondary";
  const sThigh: Slot = p.bottom === "skirt" ? "dark" : legSlot;
  const sLowThigh: Slot = p.bottom === "shorts" ? "skin" : sThigh;
  const sShin: Slot = p.bottom === "shorts" ? "skin" : p.bottom === "skirt" ? "dark" : legSlot;

  // ---- torso: one lathe, with chest / belly / seat pushed out ----
  const torso: Profile = [
    [0.0, yCrotch - 0.025],
    [hip * 0.78, yCrotch],
    [hip, yHip + 0.02],
    [waist, yWaist],
    [chest, yChest],
    [shoulder * 0.92, yShoulder - 0.04],
    [shoulder * 0.55, yShoulder + 0.025],
    [neckR * 1.2, yNeck - 0.01],
    [0.0, yNeck],
  ];
  const bust = clamp((f - 0.35) / 0.65, 0, 1) * (0.6 + 0.5 * w);
  const bustPush = (y: number) => bust * 0.055 * bump(y, yChest - 0.015, 0.05);
  const bellyPush = (y: number) => w * w * 0.09 * bump(y, yWaist - 0.04, 0.08);
  const seatPush = (y: number) => (0.015 + 0.03 * f + 0.02 * w) * bump(y, yHip, 0.05);
  const shapeTorso = (g: THREE.BufferGeometry) => {
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const across = 1 - Math.min(1, Math.abs(x) / (chest * 1.1));
      if (z > 0) pos.setZ(i, z + (bustPush(y) + bellyPush(y)) * (0.4 + 0.6 * across));
      else pos.setZ(i, z - seatPush(y) * (0.5 + 0.5 * across));
    }
    return g;
  };
  const splitAt = top === "jumpsuit" || top === "coat" ? 0 : 2;
  if (splitAt) {
    k.add(shapeTorso(latheGeo(torso.slice(0, splitAt + 1), 8, depth)), legSlot);
    k.add(shapeTorso(latheGeo([[0, torso[splitAt][1]], ...torso.slice(splitAt)], 8, depth)), sTorso);
  } else {
    k.add(shapeTorso(latheGeo(torso, 8, depth)), sTorso);
  }
  const torsoFront = (y: number, x = 0) => polyFrontZ(x, radiusAt(torso, y), 8) * depth + bustPush(y) + bellyPush(y);

  // ---- neck (runs into torso and head) ----
  k.chain([V(0, yNeck - 0.05, 0), V(0, hy - 0.06, 0.005)], [neckR * 1.1, neckR], ["skin"], 6);

  // ---- arms: one continuous chain each ----
  const spread = 0.26;
  for (const s of [-1, 1]) {
    const dir = V(s * Math.sin(spread), -Math.cos(spread), 0);
    const root = V(s * shoulder * 0.62, yShoulder - 0.02, 0);
    const sh = V(s * (shoulder + 0.005), yShoulder - 0.055, 0);
    const el = sh.clone().addScaledVector(dir, 0.27).add(V(0, 0, -0.01));
    const wr = el.clone().addScaledVector(dir, 0.245).add(V(0, 0, 0.035));
    k.chain([root, sh, el, wr], [armR * 0.95, armR * 1.18, armR * 0.82, armR * 0.6], [sUpper, sUpper, sFore], 6);
    // hand: chunky mitten overlapping the wrist
    const hd = wr.clone().sub(el).normalize();
    const hq = new THREE.Quaternion().setFromUnitVectors(UP, hd);
    k.add(new THREE.BoxGeometry(armR * 1.25, 0.1, armR * 0.85), sHand, { pos: wr.clone().addScaledVector(hd, 0.045), quat: hq });
    // cuffs / bracers
    const cuff = (slot: Slot, len: number, r: number) =>
      k.chain([wr.clone().addScaledVector(hd, -len), wr.clone().addScaledVector(hd, -0.005)], [armR * r, armR * (r - 0.05)], [slot], 6);
    if (top === "armour") cuff("metal", 0.12, 0.85);
    if (top === "jumpsuit" || top === "jacket" || top === "hoodie") cuff("secondary", 0.035, 0.72);
  }

  // ---- legs: one continuous chain each, rooted inside the pelvis ----
  const legX = hip * 0.52;
  for (const s of [-1, 1]) {
    const root = V(s * legX * 0.55, yHip + 0.02, 0);
    const hp = V(s * legX, yCrotch - 0.03, 0);
    const kn = V(s * legX * 0.9, yKnee, 0.015);
    const mid = hp.clone().lerp(kn, 0.5);
    const an = V(s * legX * 0.85, yAnkle + 0.02, -0.005);
    k.chain([root, hp, mid, kn, an], [thighR * 0.95, thighR, thighR * 0.86, thighR * 0.62, thighR * 0.42], [sThigh, sThigh, sLowThigh, sShin], 6);
    if (p.bottom === "cargo") {
      k.box(0.05, 0.08, 0.07, "dark", V(s * (legX + thighR * 0.75), lerp(yCrotch, yKnee, 0.35), 0.01));
      k.box(thighR * 1.4, 0.05, 0.03, "secondary", V(kn.x, kn.y, kn.z + thighR * 0.58));
    }
    if (p.bottom === "shorts") k.chain([mid.clone().add(V(0, 0.015, 0)), mid.clone().add(V(0, -0.03, 0))], [thighR * 0.93, thighR * 0.9], [legSlot], 6);
    buildShoe(k, p.shoes, an, s, thighR);
  }

  // ---- head: 6-sided, 6 profile points ----
  const jaw = 0.07 + 0.03 * p.jaw - 0.01 * f;
  const head: Profile = [
    [0.0, -0.14],
    [jaw, -0.122],
    [0.112, -0.03],
    [0.118, 0.04],
    [0.086, 0.13],
    [0.0, 0.155],
  ];
  const headDepth = 1.0;
  const HSEG = 6;
  k.add(latheGeo(head, HSEG, headDepth), "skin", { pos: V(0, hy, 0) });
  const surfaceZ = (x: number, y: number) => polyFrontZ(x, radiusAt(head, y), HSEG) * headDepth;
  const front = (y: number) => surfaceZ(0, y);

  // PNG decals: planes bent to sit just above the head surface
  const decal = (mat: THREE.Material, dw: number, dh: number, cx: number, cy: number, flip: boolean, rot = 0) => {
    const geo = new THREE.PlaneGeometry(dw, dh, 10, 2);
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    const c = Math.cos(rot), sn = Math.sin(rot);
    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i), ly = pos.getY(i);
      const x = cx + lx * c - ly * sn;
      const y = cy + lx * sn + ly * c;
      pos.setXYZ(i, x, y, surfaceZ(x, y) + 0.0015);
      if (flip) uv.setX(i, 1 - uv.getX(i));
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(0, hy, 0);
    k.group.add(mesh);
  };
  const eyeY = 0.0;
  const eyeW = (0.034 + 0.013 * p.eyes) / 0.64;
  const browW = 0.046 / 0.86;
  const browH = (browW / 4) * (1.7 + 1.5 * p.brow);
  for (const s of [-1, 1]) {
    decal(mats.eye, eyeW, eyeW / 2, s * 0.043, eyeY, s < 0);
    decal(mats.brow, browW, browH, s * 0.044, eyeY + 0.03 + 0.004 * p.eyes, s < 0, s * (0.03 - 0.08 * f));
  }
  const mouthW = (0.04 + 0.012 * p.jaw) / 0.66;
  decal(mats.mouth, mouthW, (mouthW / 2) * (0.95 + 0.6 * p.lips), 0, -0.078, false);

  // nose: a single primitive in the warm skin slot
  const noseY = -0.035;
  const nw = 0.018 + 0.014 * p.nose;
  const nz = front(noseY);
  if (p.noseStyle === "button") {
    k.box(nw, 0.03, 0.026, "warm", V(0, hy + noseY, nz + 0.006), new THREE.Euler(-0.2, 0, 0));
  } else if (p.noseStyle === "wedge") {
    k.add(new THREE.CylinderGeometry(0.001, nw * 0.75, 0.05, 3, 1), "warm", { pos: V(0, hy + noseY + 0.004, nz + 0.004), rot: new THREE.Euler(-0.32, 0, 0) });
  } else if (p.noseStyle === "round") {
    k.add(new THREE.IcosahedronGeometry(nw * 0.7, 0), "warm", { pos: V(0, hy + noseY - 0.006, nz + 0.005), scale: V(1, 0.85, 0.9) });
  } else {
    k.box(nw * 0.8, 0.055, 0.022, "warm", V(0, hy + noseY + 0.006, nz + 0.008), new THREE.Euler(-0.28, 0, 0));
  }

  // ---- hair ----
  buildHair(k, p.hair, hy, head, headDepth);

  // ---- garments ----
  const zipZ = (y: number) => torsoFront(y) + 0.004;
  if (top === "jumpsuit") {
    k.box(chest * 0.95, 0.11, 0.02, "secondary", V(0, yChest + 0.04, torsoFront(yChest + 0.04)));
    k.box(0.014, yChest - yHip, 0.01, "accent", V(0, (yChest + yHip) / 2 - 0.03, zipZ(yWaist)));
  }
  if (top === "jacket" || top === "hoodie") {
    k.box(0.014, yShoulder - yHip - 0.06, 0.01, "accent", V(0, (yShoulder + yHip) / 2 - 0.04, zipZ(yWaist)));
    k.lathe([[waist * 1.06 + 0.004, yHip + 0.01], [lerp(hip, waist, 0.4) * 1.1, yHip + 0.07]], "secondary", { depth: depth * 1.05 });
  }
  if (top === "jacket") k.lathe([[neckR * 1.35, yNeck - 0.05], [neckR * 1.7, yNeck + 0.05]], "secondary", { seg: 6 });
  if (top === "hoodie") {
    k.lathe(head.slice(1, 5).map(([r, y]) => [r * 1.22, y] as [number, number]), "secondary", {
      depth: headDepth * 1.12, pos: V(0, hy - 0.03, -0.03), seg: 5, phiStart: Math.PI / 5, phiLen: (Math.PI * 8) / 5,
    });
  }
  if (top === "armour") {
    k.box(chest * 1.7, 0.2, 0.06, "primary", V(0, yChest + 0.01, torsoFront(yChest) - 0.01), new THREE.Euler(-0.1, 0, 0));
    k.box(chest * 0.5, 0.03, 0.02, "accent", V(0, yChest + 0.03, torsoFront(yChest) + 0.03));
    for (let i = 0; i < 2; i++) k.box(waist * 1.5, 0.04, 0.03, "metal", V(0, yWaist - 0.02 - i * 0.055, torsoFront(yWaist - 0.02 - i * 0.055)));
  }
  if (top === "tank") k.box(chest * 1.1, 0.016, 0.012, "accent", V(0, yChest - 0.07, torsoFront(yChest - 0.07) + 0.002));
  if (top === "coat") {
    k.lathe([[waist * 1.06, yWaist], [hip * 1.2, yCrotch], [hip * 1.5, yKnee - 0.04]], "primary", { depth: depth * 1.08, seg: 8, phiStart: Math.PI / 8 + Math.PI / 4, phiLen: (Math.PI * 6) / 4 });
    k.lathe([[neckR * 1.4, yNeck - 0.05], [neckR * 2.1, yNeck + 0.07]], "secondary", { seg: 6, phiStart: Math.PI / 6 + Math.PI / 3, phiLen: (Math.PI * 4) / 3 });
    k.lathe([[waist * 1.05, yWaist - 0.03], [waist * 1.05, yWaist + 0.03]], "secondary", { depth: depth * 1.04 });
  }
  if (p.bottom === "skirt" && top !== "coat") {
    k.lathe([[waist * 1.06, yWaist - 0.02], [hip * 1.15, yHip], [hip * 1.45, yKnee + 0.1]], "secondary", { depth: depth * 1.1 });
    k.lathe([[hip * 1.455, yKnee + 0.1], [hip * 1.46, yKnee + 0.118]], "accent", { depth: depth * 1.1 });
  }

  // ---- accessories ----
  if (has("belt")) {
    const by = yHip + 0.06;
    const br = radiusAt(torso, by) * 1.06;
    k.lathe([[br, by - 0.02], [br, by + 0.02]], "dark", { depth: depth * 1.04 });
    k.box(0.05, 0.035, 0.014, "accent", V(0, by, polyFrontZ(0, br, 8) * depth * 1.04 + bellyPush(by) + 0.004));
  }
  if (has("collar")) k.lathe([[neckR * 1.25, yNeck - 0.01], [neckR * 1.55, yNeck + 0.025], [neckR * 1.3, yNeck + 0.045]], "metal", { seg: 6 });
  if (has("pauldron")) {
    k.add(new THREE.SphereGeometry(armR * 2.1, 5, 2, 0, Math.PI * 2, 0, Math.PI / 2), "secondary", {
      pos: V(-shoulder - 0.005, yShoulder - 0.045, 0), rot: new THREE.Euler(0, 0, 0.4), scale: V(1, 0.75, 1),
    });
  }
  if (has("jetpack")) {
    const back = -(chest * depth) - 0.045;
    k.box(0.22, 0.3, 0.09, "metal", V(0, yChest - 0.03, back));
    for (const s of [-1, 1]) {
      k.chain([V(s * 0.085, yChest + 0.1, back - 0.055), V(s * 0.085, yChest - 0.17, back - 0.055)], [0.042, 0.046], ["secondary"], 6);
      k.add(new THREE.ConeGeometry(0.036, 0.06, 6), "accent", { pos: V(s * 0.085, yChest - 0.2, back - 0.055) });
      k.chain([V(s * shoulder * 0.55, yShoulder + 0.01, 0), V(s * chest * 0.55, yWaist + 0.04, torsoFront(yWaist + 0.04) + 0.006)], [0.014, 0.014], ["dark"], 4);
    }
  }
  if (has("visor")) {
    k.lathe([[0.118 * 1.07, -0.012], [0.118 * 1.08, 0.04]], "accent", { pos: V(0, hy, 0), seg: 3, phiStart: -Math.PI / 2, phiLen: Math.PI });
  }
  if (has("headset")) {
    for (const s of [-1, 1]) k.chain([V(s * 0.135, hy, 0), V(s * 0.105, hy, 0)], [0.036, 0.036], ["metal"], 6);
    k.chain([V(-0.13, hy - 0.02, 0.01), V(-0.06, hy - 0.08, front(-0.08) + 0.02)], [0.006, 0.006], ["dark"], 4);
    k.add(new THREE.IcosahedronGeometry(0.013, 0), "accent", { pos: V(-0.06, hy - 0.08, front(-0.08) + 0.02) });
  }

  k.build(mats.body);

  // overall height
  const hs = 0.92 + 0.16 * p.height;
  k.group.scale.set(lerp(1, hs, 0.4), hs, lerp(1, hs, 0.4));
  k.group.userData.width = Math.max(shoulder + armR * 2, hip * 1.4);
  return k.group;
}

function buildHair(k: Kit, style: HairStyle, hy: number, head: Profile, hd: number) {
  if (style === "bald") return;
  const sc = style === "buzz" ? 1.035 : style === "curly" ? 1.12 : 1.075;
  const at = (y: number) => radiusAt(head, y) * sc;
  const pos = V(0, hy, 0);

  if (style === "mohawk") {
    for (let i = 0; i < 4; i++) {
      const a = -0.55 + i * 0.5;
      k.add(new THREE.ConeGeometry(0.035, 0.1, 4), "hair", { pos: V(0, hy + Math.cos(a) * 0.145 + 0.02, Math.sin(a) * 0.12), rot: new THREE.Euler(a, 0, 0) });
    }
    return;
  }
  // cap (top of head) + back panel, both aligned with the head facets
  const capY = style === "buzz" ? 0.065 : 0.055;
  const capProfile: Profile = [[at(capY), capY], ...head.filter(([, y]) => y > capY).map(([r, y]) => [r * sc, y + 0.004] as [number, number])];
  k.lathe(capProfile, "hair", { depth: hd * sc, pos, seg: 6 });
  const backLow = style === "buzz" ? -0.05 : -0.09;
  const backProfile: Profile = [[at(backLow), backLow], ...head.filter(([, y]) => y > backLow && y < capY).map(([r, y]) => [r * sc, y] as [number, number]), [at(capY), capY]];
  k.lathe(backProfile, "hair", { depth: hd * sc, pos, seg: 3, phiStart: Math.PI / 2, phiLen: Math.PI });

  if (style === "short") k.box(0.14, 0.035, 0.05, "hair", V(0.015, hy + 0.1, 0.09), new THREE.Euler(0.55, 0, -0.12));
  if (style === "long") {
    k.box(0.22, 0.3, 0.06, "hair", V(0, hy - 0.1, -0.09), new THREE.Euler(-0.1, 0, 0));
    for (const s of [-1, 1]) k.box(0.045, 0.24, 0.09, "hair", V(s * 0.115, hy - 0.06, -0.01), new THREE.Euler(0, 0, s * 0.05));
    k.box(0.19, 0.035, 0.05, "hair", V(0, hy + 0.1, 0.09), new THREE.Euler(0.55, 0, 0));
  }
  if (style === "ponytail") k.chain([V(0, hy + 0.08, -0.12), V(0, hy - 0.04, -0.16), V(0, hy - 0.18, -0.15)], [0.04, 0.032, 0.012], ["hair"], 5);
  if (style === "bun") k.add(new THREE.IcosahedronGeometry(0.06, 0), "hair", { pos: V(0, hy + 0.12, -0.085) });
  if (style === "curly") {
    const pts = [[0, 0.15, 0], [0.09, 0.1, 0.02], [-0.09, 0.1, 0.02], [0.06, 0.08, -0.1], [-0.06, 0.08, -0.1], [0, 0.02, -0.12]];
    for (const [x, y, z] of pts) k.add(new THREE.IcosahedronGeometry(0.075, 0), "hair", { pos: V(x, hy + y, z) });
  }
  if (style === "locs") {
    for (let i = 0; i < 6; i++) {
      const a = Math.PI * 0.6 + (i / 5) * Math.PI * 0.8;
      const x = Math.sin(a) * 0.11, z = Math.cos(a) * 0.11;
      k.chain([V(x, hy + 0.04, z), V(x * 1.35, hy - 0.2 - (i % 2) * 0.04, z * 1.35 - 0.02)], [0.018, 0.013], ["hair"], 4);
    }
  }
}

function buildShoe(k: Kit, shoe: Shoe, an: V3, s: number, thighR: number) {
  const r = thighR * 0.42;
  if (shoe === "boots") {
    k.chain([V(an.x, an.y + 0.16, an.z), V(an.x, 0.05, an.z)], [r * 1.18, r * 1.25], ["dark"], 6);
    k.box(0.1, 0.075, 0.21, "dark", V(an.x, 0.038, an.z + 0.045));
    k.box(0.104, 0.016, 0.214, "accent", V(an.x, 0.008, an.z + 0.045));
  } else if (shoe === "mag-boots") {
    k.chain([V(an.x, an.y + 0.2, an.z), V(an.x, 0.06, an.z)], [r * 1.45, r * 1.55], ["metal"], 6);
    k.box(0.12, 0.085, 0.23, "metal", V(an.x, 0.043, an.z + 0.045));
    k.box(0.124, 0.022, 0.06, "accent", V(an.x, 0.05, an.z + 0.13));
    k.box(0.02, 0.06, 0.04, "accent", V(an.x + s * (r * 1.5 + 0.004), an.y + 0.12, an.z));
  } else {
    k.box(0.095, 0.065, 0.2, "secondary", V(an.x, 0.035, an.z + 0.045));
    k.box(0.1, 0.016, 0.205, "white", V(an.x, 0.008, an.z + 0.045));
    k.box(0.097, 0.012, 0.05, "accent", V(an.x, 0.05, an.z + 0.11));
  }
}
