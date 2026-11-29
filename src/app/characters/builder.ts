import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { paintGeometry, Slot } from "./palette";
import type { BrowStyle, EyeStyle, MouthStyle } from "./face";

export const HAIR_STYLES = ["bald", "buzz", "short", "quiff", "bob", "long", "ponytail", "bun", "topknot", "curly", "afro", "mohawk", "locs"] as const;
export const BEARDS = ["none", "moustache", "goatee", "full"] as const;
export const TOPS = ["tee", "rollneck", "vest", "jumpsuit", "jacket", "hoodie", "armour", "tank", "coat"] as const;
export const BOTTOMS = ["pants", "cargo", "skirt", "shorts", "leggings"] as const;
export const SHOES = ["sneakers", "boots", "mag-boots"] as const;
export const NOSE_STYLES = ["button", "wedge", "round", "long"] as const;
export const ACCESSORIES = ["glasses", "visor", "headset", "backpack", "jetpack", "pauldron", "belt", "gloves", "collar", "legwarmers"] as const;
export const POSES = ["idle", "hands-on-hips", "wave", "phone", "carry", "hold-up", "shy", "walk", "crouch", "lean-back"] as const;
export const PROPS = ["none", "bag", "staff", "phone", "cup", "plant", "datapad"] as const;

export type HairStyle = (typeof HAIR_STYLES)[number];
export type Beard = (typeof BEARDS)[number];
export type Top = (typeof TOPS)[number];
export type Bottom = (typeof BOTTOMS)[number];
export type Shoe = (typeof SHOES)[number];
export type NoseStyle = (typeof NOSE_STYLES)[number];
export type Accessory = (typeof ACCESSORIES)[number];
export type PoseName = (typeof POSES)[number];
export type Prop = (typeof PROPS)[number];

/** A pose that suits each prop (used when the prop changes). */
export const POSE_FOR_PROP: Record<Prop, PoseName | null> = {
  none: null,
  bag: "idle",
  staff: "hold-up",
  phone: "phone",
  cup: "hold-up",
  plant: "carry",
  datapad: "hold-up",
};

export interface CharacterParams {
  frame: number; // 0 = masculine, 1 = feminine
  weight: number; // 0 slim .. 1 heavy
  muscle: number; // 0 .. 1
  height: number; // 0 short .. 1 tall
  age: number; // 0 child .. 1 adult
  headSize: number; // 0 small .. 1 big
  legs: number; // 0 short .. 1 long
  jaw: number;
  nose: number;
  lips: number;
  eyes: number;
  brow: number;
  eyeStyle: EyeStyle;
  browStyle: BrowStyle;
  mouthStyle: MouthStyle;
  noseStyle: NoseStyle;
  hair: HairStyle;
  beard: Beard;
  top: Top;
  bottom: Bottom;
  shoes: Shoe;
  accessories: Accessory[];
  pose: PoseName;
  prop: Prop;
}

export interface Materials {
  body: THREE.Material;
  eye: THREE.Material;
  brow: THREE.Material;
  mouth: THREE.Material;
}

// ---------------------------------------------------------------- poses
// Angles in radians. L = character's left (+x), R = character's right.
interface LegP { flex: number; abd: number; knee: number }
interface PoseDef { lean: number; side: number; turn: number; head: [number, number, number]; lL: LegP; lR: LegP }

const leg = (flex: number, knee: number, abd = 0.03): LegP => ({ flex, abd, knee });

const POSE_DEFS: Record<PoseName, PoseDef> = {
  idle: { lean: 0.02, side: 0.03, turn: 0, head: [0.04, 0.08, -0.05], lL: leg(0.02, 0.02, 0.06), lR: leg(0.1, 0.22, 0.02) },
  "hands-on-hips": { lean: -0.04, side: -0.04, turn: 0, head: [-0.06, -0.1, 0.06], lL: leg(-0.02, 0.0, 0.12), lR: leg(0.04, 0.05, 0.12) },
  wave: { lean: -0.02, side: 0.05, turn: 0.05, head: [-0.04, -0.15, 0.08], lL: leg(0.08, 0.2, 0.03), lR: leg(0.0, 0.0, 0.07) },
  phone: { lean: 0.03, side: -0.05, turn: 0, head: [0.04, -0.12, -0.18], lL: leg(0.0, 0.0, 0.06), lR: leg(0.12, 0.3, 0.0) },
  carry: { lean: -0.05, side: 0, turn: 0, head: [0.16, 0, 0], lL: leg(0.02, 0.04, 0.06), lR: leg(0.02, 0.04, 0.06) },
  "hold-up": { lean: 0.0, side: 0.04, turn: 0, head: [0.12, -0.08, 0.04], lL: leg(0.05, 0.12, 0.04), lR: leg(0.0, 0.0, 0.07) },
  shy: { lean: 0.16, side: 0.0, turn: 0, head: [0.3, 0.12, 0.1], lL: leg(0.02, 0.08, -0.06), lR: leg(0.04, 0.16, -0.08) },
  walk: { lean: 0.07, side: 0, turn: 0.04, head: [0.04, 0, 0], lL: leg(0.42, 0.12, 0.03), lR: leg(-0.32, 0.45, 0.03) },
  crouch: { lean: 0.5, side: 0.03, turn: 0, head: [-0.2, 0.1, 0], lL: leg(1.15, 2.05, 0.2), lR: leg(0.7, 1.75, 0.16) },
  "lean-back": { lean: -0.14, side: 0.03, turn: -0.05, head: [-0.12, 0.15, 0], lL: leg(0.18, 0.05, 0.08), lR: leg(-0.05, 0.0, 0.08) },
};

/** Body landmarks (torso space, before the spine lean) that arm poses aim at. */
interface Body { sh: number; yS: number; yHip: number; yWaist: number; yChest: number; hip: number; waist: number; zF: number; hy: number; headR: number; reach: number }
/** An arm pose: wrist target + a hint for which way the elbow points. s = +1 left, -1 right. */
type ArmIK = (s: number, B: Body) => { t: V3; h: V3 };
const down = (s: number, B: Body, out = 0.1, fwd = 0.04, lift = 0): { t: V3; h: V3 } => ({ t: V(s * (B.sh + out), B.yS - 0.05 - B.reach * 0.95 + lift, fwd), h: V(s * 0.25, 0, -1) });
const ARM_IK: Record<PoseName, { L: ArmIK; R: ArmIK }> = {
  idle: { L: (s, B) => down(s, B, 0.1, 0.03), R: (s, B) => down(s, B, 0.08, 0.06, 0.03) },
  "hands-on-hips": { L: (s, B) => ({ t: V(s * (B.hip + 0.035), B.yHip + 0.07, -0.01), h: V(s, 0.15, -0.35) }), R: (s, B) => ({ t: V(s * (B.hip + 0.035), B.yHip + 0.07, -0.01), h: V(s, 0.15, -0.35) }) },
  wave: { L: (s, B) => down(s, B), R: (s, B) => ({ t: V(s * (B.sh + 0.2), B.yS + 0.24, 0.06), h: V(s, -1, -0.1) }) },
  phone: {
    L: (s, B) => ({ t: V(-s * 0.02, B.yChest - 0.06, B.zF + 0.07), h: V(s, -1, 0) }),
    R: (s, B) => ({ t: V(s * (B.headR + 0.02), B.hy - 0.01, 0.02), h: V(s * 0.5, -1, 0.35) }),
  },
  carry: { L: (s, B) => ({ t: V(s * 0.085, B.yWaist + 0.06, B.zF + 0.12), h: V(s, -1, -0.3) }), R: (s, B) => ({ t: V(s * 0.085, B.yWaist + 0.06, B.zF + 0.12), h: V(s, -1, -0.3) }) },
  "hold-up": { L: (s, B) => down(s, B), R: (s, B) => ({ t: V(s * (B.sh * 0.75), B.yChest - 0.06, B.zF + 0.13), h: V(s, -1, -0.4) }) },
  shy: { L: (s, B) => ({ t: V(s * 0.03, B.yHip - 0.02, B.zF * 0.7 + 0.07), h: V(s, -0.3, -0.6) }), R: (s, B) => ({ t: V(s * 0.03, B.yHip - 0.02, B.zF * 0.7 + 0.07), h: V(s, -0.3, -0.6) }) },
  walk: { L: (s, B) => ({ t: V(s * (B.sh + 0.06), B.yS - 0.05 - B.reach * 0.9, -0.2), h: V(0, 0, 1) }), R: (s, B) => ({ t: V(s * (B.sh + 0.05), B.yS - 0.05 - B.reach * 0.86, 0.24), h: V(0, 0, -1) }) },
  crouch: { L: (s, B) => ({ t: V(s * (B.sh + 0.02), B.yS - 0.05 - B.reach * 0.8, 0.3), h: V(s, 0, -1) }), R: (s, B) => ({ t: V(s * (B.sh - 0.02), B.yS - 0.05 - B.reach * 0.9, 0.36), h: V(s, 0, -1) }) },
  "lean-back": { L: (s, B) => ({ t: V(s * (B.sh + 0.08), B.yS - 0.05 - B.reach * 0.88, -0.2), h: V(s, 0, -0.5) }), R: (s, B) => ({ t: V(s * (B.sh + 0.08), B.yS - 0.05 - B.reach * 0.88, -0.2), h: V(s, 0, -0.5) }) },
};

/** Two-bone IK: shoulder S to wrist target T with bone lengths a, b; elbow bends toward hint. */
function solveArm(S: V3, T: V3, a: number, b: number, hint: V3) {
  const toT = T.clone().sub(S);
  const d = clamp(toT.length(), Math.abs(a - b) + 1e-3, a + b - 1e-3);
  const dir = toT.normalize();
  const x = (a * a - b * b + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, a * a - x * x));
  let perp = hint.clone().sub(dir.clone().multiplyScalar(hint.dot(dir)));
  if (perp.lengthSq() < 1e-6) perp = V(0, 0, -1).sub(dir.clone().multiplyScalar(-dir.z));
  perp.normalize();
  const E = S.clone().addScaledVector(dir, x).addScaledVector(perp, h);
  const W = S.clone().addScaledVector(dir, d);
  return { E, W, d1: E.clone().sub(S).normalize(), d2: W.clone().sub(E).normalize() };
}

// ---------------------------------------------------------------- helpers

type V3 = THREE.Vector3;
type Profile = [number, number][];
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const lerp = THREE.MathUtils.lerp;
const clamp = THREE.MathUtils.clamp;
const bump = (y: number, c: number, w: number) => Math.exp(-(((y - c) / w) ** 2));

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

function latheGeo(profile: Profile, seg: number, depth = 1, phiStart = Math.PI / seg, phiLen = Math.PI * 2) {
  const pts = profile.map(([r, y]) => new THREE.Vector2(Math.max(0.0001, r), y));
  const g = new THREE.LatheGeometry(pts, seg, phiStart, phiLen).toNonIndexed();
  g.scale(1, 1, depth);
  return orient(g, (c) => V(0, c.y, 0));
}

/** Continuous low-poly tube through a chain of points; rings are shared, so limbs never break apart. */
function tubeChain(points: V3[], radii: number[], seg = 6, flatten = 1) {
  const n = points.length;
  const rings: V3[][] = [];
  const tangents: V3[] = [];
  for (let i = 0; i < n; i++) {
    const t = points[Math.min(n - 1, i + 1)].clone().sub(points[Math.max(0, i - 1)]).normalize();
    tangents.push(t);
    let ref = V(0, 0, 1);
    if (Math.abs(t.dot(ref)) > 0.9) ref = V(1, 0, 0);
    const nrm = ref.clone().sub(t.clone().multiplyScalar(t.dot(ref))).normalize();
    const bin = t.clone().cross(nrm).normalize();
    const ring: V3[] = [];
    for (let k = 0; k < seg; k++) {
      const a = Math.PI / 2 + ((k + 0.5) * 2 * Math.PI) / seg;
      ring.push(points[i].clone().addScaledVector(bin, Math.cos(a) * radii[i]).addScaledVector(nrm, Math.sin(a) * radii[i] * flatten));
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
    const len2 = Math.max(1e-9, axis.lengthSq());
    orient(g, (cen) => {
      if (i === 0 && cen.distanceTo(p0) < radii[0] * 0.9) return p0.clone().addScaledVector(tangents[0], 0.01);
      if (i === n - 2 && cen.distanceTo(p1) < radii[n - 1] * 0.9) return p1.clone().addScaledVector(tangents[n - 1], -0.01);
      const t = clamp(cen.clone().sub(p0).dot(axis) / len2, 0, 1);
      return p0.clone().addScaledVector(axis, t);
    });
    segments.push(g);
  }
  return segments;
}

/** Small wedge shoe: box with the toe's top edge pulled down and narrowed. */
function wedgeGeo(w: number, h: number, l: number) {
  const g = new THREE.BoxGeometry(w, h, l, 1, 1, 2).toNonIndexed();
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i), z = pos.getZ(i);
    if (z > l * 0.1) {
      pos.setX(i, pos.getX(i) * 0.82);
      if (y > 0) pos.setY(i, y - h * 0.55 * (z > l * 0.4 ? 1 : 0.45));
    }
  }
  return g;
}

// ---------------------------------------------------------------- kit

interface Part { geo: THREE.BufferGeometry; slot: Slot; region?: string; flat?: boolean; facet?: number }
interface AddOpts { pos?: V3; rot?: THREE.Euler; quat?: THREE.Quaternion; scale?: V3; flat?: boolean; region?: string; facet?: number }

class Kit {
  parts: Part[] = [];
  group = new THREE.Group();
  matrix = new THREE.Matrix4();
  region?: string;

  add(geo: THREE.BufferGeometry, slot: Slot, o: AddOpts = {}) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    const q = o.quat ?? new THREE.Quaternion().setFromEuler(o.rot ?? new THREE.Euler());
    g.applyMatrix4(new THREE.Matrix4().compose(o.pos ?? V(0, 0, 0), q, o.scale ?? V(1, 1, 1)));
    g.applyMatrix4(this.matrix);
    for (const k of Object.keys(g.attributes)) if (k !== "position") g.deleteAttribute(k);
    this.parts.push({ geo: g, slot, region: o.region ?? this.region, flat: o.flat, facet: o.facet });
  }
  lathe(profile: Profile, slot: Slot, o: { depth?: number; pos?: V3; seg?: number; phiStart?: number; phiLen?: number; region?: string } = {}) {
    const seg = o.seg ?? 8;
    this.add(latheGeo(profile, seg, o.depth ?? 1, o.phiStart ?? Math.PI / seg, o.phiLen), slot, { pos: o.pos, region: o.region });
  }
  chain(points: V3[], radii: number[], slots: Slot | Slot[], seg = 6, o: { region?: string; flatten?: number } = {}) {
    const sl = Array.isArray(slots) ? slots : [slots];
    tubeChain(points, radii, seg, o.flatten ?? 1).forEach((g, i) => this.add(g, sl[Math.min(i, sl.length - 1)], { region: o.region }));
  }
  box(w: number, h: number, d: number, slot: Slot, pos: V3, rot?: THREE.Euler, o: AddOpts = {}) {
    this.add(new THREE.BoxGeometry(w, h, d), slot, { ...o, pos, rot });
  }
  /** Stripes, zips and glows: one flat colour. */
  accent(geo: THREE.BufferGeometry, o: AddOpts) {
    this.add(geo, "accent", { ...o, flat: true });
  }

  build(mat: THREE.Material) {
    const ranges: Record<string, [number, number]> = {};
    for (const p of this.parts) {
      if (!p.region) continue;
      p.geo.computeBoundingBox();
      const bb = p.geo.boundingBox!;
      const r = ranges[p.region] ?? [Infinity, -Infinity];
      ranges[p.region] = [Math.min(r[0], bb.min.y), Math.max(r[1], bb.max.y)];
    }
    const painted = this.parts.map((p) => {
      let range = p.region ? ranges[p.region] : undefined;
      if (!range) {
        p.geo.computeBoundingBox();
        range = [p.geo.boundingBox!.min.y, p.geo.boundingBox!.max.y];
      }
      return paintGeometry(p.geo, p.slot, range, { flat: p.flat, facet: p.facet });
    });
    const merged = mergeGeometries(painted, false)!;
    painted.forEach((g) => g.dispose());
    const mesh = new THREE.Mesh(merged, mat);
    mesh.name = "body";
    this.group.add(mesh);
    return mesh;
  }
}

// ---------------------------------------------------------------- character

export function buildCharacter(p: CharacterParams, mats: Materials): THREE.Group {
  const k = new Kit();
  const f = p.frame, w = p.weight, m = p.muscle, mf = 1 - f;
  const ch = clamp(1 - p.age, 0, 1); // child factor
  const has = (a: Accessory) => p.accessories.includes(a);
  const pose = POSE_DEFS[p.pose];

  // ---- proportions: bold, stylised, readable silhouettes ----
  const adult = 1 - 0.85 * ch;
  const thin = 1 - 0.16 * ch;
  const hsz = (0.86 + 0.52 * p.headSize) * (1 + 0.42 * ch); // head scale
  const shoulder = (0.175 + 0.06 * mf + 0.05 * m + 0.03 * w) * (1 - 0.18 * ch);
  const chest = (0.142 + 0.03 * mf + 0.07 * w + 0.03 * m) * (1 - 0.15 * ch);
  const waist = (0.108 + 0.15 * w + 0.014 * mf) * (1 - 0.08 * ch);
  const hip = (0.124 + 0.065 * f * adult + 0.075 * w) * (1 - 0.1 * ch);
  const depth = 0.6 + 0.24 * w + 0.04 * m + 0.08 * ch;
  const neckR = (0.042 + 0.018 * m + 0.008 * mf + 0.014 * w) * thin;
  const armR = (0.04 + 0.034 * w + 0.032 * m - 0.004 * f) * thin;
  const thighR = (0.07 + 0.06 * w + 0.016 * m + 0.016 * f * adult) * thin;
  const handS = (0.92 + 0.22 * m + 0.1 * w) * thin;

  const legLen = (0.6 + 0.24 * p.legs) * (1 - 0.06 * ch);
  const yAnkle = 0.075;
  const yKnee = yAnkle + legLen * 0.48;
  const yCrotch = yKnee + legLen * 0.52;
  const yHip = yCrotch + 0.07;
  const torsoLen = 0.52 * (1 - 0.1 * ch);
  const yWaist = yHip + torsoLen * 0.3;
  const yChest = yWaist + torsoLen * 0.33;
  const yShoulder = yChest + torsoLen * 0.26;
  const yNeck = yShoulder + 0.055;
  const hy = yNeck + 0.125 * hsz;
  const upLen = 0.265 * (1 - 0.12 * ch), foreLen = 0.24 * (1 - 0.12 * ch);

  // ---- outfit slots ----
  const top = p.top;
  const sTorso: Slot = top === "armour" || top === "vest" ? "secondary" : "primary";
  const sleeveSlot: Slot = top === "vest" ? "secondary" : "primary";
  const armSlots: Slot[] =
    top === "tank" ? ["skin", "skin", "skin", "skin", "skin"]
      : top === "tee" ? [sleeveSlot, sleeveSlot, "skin", "skin", "skin"]
        : top === "armour" ? ["primary", "primary", "primary", "skin", "skin"]
          : [sleeveSlot, sleeveSlot, sleeveSlot, sleeveSlot, sleeveSlot];
  const sHand: Slot = has("gloves") ? "dark" : "skin";
  const legSlot: Slot = top === "jumpsuit" ? "primary" : p.bottom === "leggings" ? "dark" : "secondary";
  const sThigh: Slot = p.bottom === "skirt" ? "dark" : legSlot;
  const sLowThigh: Slot = p.bottom === "shorts" ? "skin" : sThigh;
  const sShin: Slot = p.bottom === "shorts" ? "skin" : p.bottom === "skirt" ? "dark" : legSlot;

  // ---- spine + head transforms ----
  const pivot = V(0, yHip, 0);
  const Mspine = new THREE.Matrix4()
    .makeTranslation(pivot.x, pivot.y, pivot.z)
    .multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(pose.lean, pose.turn, pose.side, "YXZ")))
    .multiply(new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z));
  const neckTop = V(0, yNeck + 0.02, 0);
  const Mhead = Mspine.clone()
    .multiply(new THREE.Matrix4().makeTranslation(neckTop.x, neckTop.y, neckTop.z))
    .multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(pose.head[0], pose.head[1], pose.head[2], "YXZ")))
    .multiply(new THREE.Matrix4().makeTranslation(0, hy - neckTop.y, 0))
    .multiply(new THREE.Matrix4().makeScale(hsz, hsz, hsz)); // head-local: origin at head centre, unit head
  const toWorld = (v: V3, M: THREE.Matrix4) => v.clone().applyMatrix4(M);

  // ================================================================ UPPER BODY (spine space)
  k.matrix = Mspine;
  k.region = "torso";
  const torso: Profile = [
    [0.0, yCrotch - 0.025],
    [hip * 0.8, yCrotch],
    [hip, yHip + 0.02],
    [waist, yWaist],
    [chest, yChest],
    [shoulder * 0.9, yShoulder - 0.045],
    [shoulder * 0.5, yShoulder + 0.02],
    [neckR * 1.2, yNeck - 0.01],
    [0.0, yNeck],
  ];
  const bust = clamp((f - 0.35) / 0.65, 0, 1) * (0.6 + 0.5 * w) * adult;
  const bustPush = (y: number) => bust * 0.055 * bump(y, yChest - 0.015, 0.05);
  const bellyPush = (y: number) => (w * w * 0.09 + 0.02 * ch) * bump(y, yWaist - 0.04, 0.08);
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
  const torsoAt = (y: number) => radiusAt(torso, y);

  // neck (into torso and head)
  k.region = "head";
  const neckEnd = toWorld(V(0, -0.1, 0.01), Mhead).applyMatrix4(Mspine.clone().invert());
  k.chain([V(0, yNeck - 0.05, 0), neckEnd], [neckR * 1.1, neckR], "skin", 6, { region: "head" });

  // ---- arms (two-bone IK towards pose targets) ----
  const BODY: Body = { sh: shoulder, yS: yShoulder, yHip, yWaist, yChest, hip, waist, zF: torsoFront(yChest), hy: hy - 0.02, headR: 0.118 * hsz, reach: upLen + foreLen };
  const hands: Record<"L" | "R", { pos: V3; dir: V3; axis: V3; s: number }> = {} as never;
  for (const [side, s] of [["L", 1], ["R", -1]] as const) {
    const region = "arm" + side;
    const root = V(s * shoulder * 0.6, yShoulder - 0.02, 0);
    const sh = V(s * (shoulder + 0.004), yShoulder - 0.05, 0);
    const spec = (side === "L" ? ARM_IK[p.pose].L : ARM_IK[p.pose].R)(s, BODY);
    const { E: el, W: wr, d1, d2 } = solveArm(sh, spec.t, upLen, foreLen, spec.h);
    let axis = d1.clone().cross(d2);
    if (axis.lengthSq() < 1e-6) axis = V(1, 0, 0);
    axis.normalize();
    const upMid = sh.clone().addScaledVector(d1, upLen * 0.45);
    const foreMid = el.clone().addScaledVector(d2, foreLen * 0.5);
    k.chain([root, sh, upMid, el, foreMid, wr], [armR * 0.95, armR * 1.15, armR * 1.0, armR * 0.8, armR * 0.72, armR * 0.58], armSlots, 6, { region });
    if (top === "tee") k.chain([upMid.clone().addScaledVector(d1, 0.012), upMid.clone().addScaledVector(d1, -0.03)], [armR * 1.08, armR * 1.12], sleeveSlot, 6, { region });
    // hand: chunky mitten + thumb, overlapping the wrist
    const hq = new THREE.Quaternion().setFromUnitVectors(UP, d2.clone().negate());
    const fwd = V(0, 0, 1).addScaledVector(d2, -d2.z);
    if (fwd.lengthSq() < 1e-6) fwd.set(-s, 0, 0);
    fwd.normalize();
    const hc = wr.clone().addScaledVector(d2, 0.045 * handS);
    k.add(new THREE.BoxGeometry(armR * 1.3 * handS + 0.012, 0.085 * handS, armR * 0.85 * handS + 0.006), sHand, { pos: hc, quat: hq, region });
    k.add(new THREE.BoxGeometry(0.022 * handS, 0.045 * handS, 0.02 * handS), sHand, {
      pos: wr.clone().addScaledVector(d2, 0.03 * handS).addScaledVector(fwd, armR * 0.55 * handS).add(V(-s * 0.012, 0, 0)), quat: hq, region,
    });
    if (top === "armour") k.chain([wr.clone().addScaledVector(d2, -0.12), wr.clone().addScaledVector(d2, -0.01)], [armR * 0.85, armR * 0.78], "metal", 6, { region });
    if (top === "jumpsuit" || top === "jacket" || top === "hoodie" || top === "rollneck") k.chain([wr.clone().addScaledVector(d2, -0.035), wr.clone().addScaledVector(d2, -0.004)], [armR * 0.72, armR * 0.67], "secondary", 6, { region });
    hands[side] = { pos: toWorld(hc, Mspine), dir: d2.clone().transformDirection(Mspine), axis: axis.clone().transformDirection(Mspine), s };
  }
  k.region = "torso";

  // ---- garments on the torso ----
  const zipZ = (y: number) => torsoFront(y) + 0.004;
  if (top === "tee") {
    k.box(chest * 0.7, 0.07, 0.01, "white", V(0, yChest - 0.02, torsoFront(yChest - 0.02) + 0.002));
    k.accent(new THREE.BoxGeometry(chest * 0.35, 0.025, 0.01), { pos: V(0, yChest - 0.02, torsoFront(yChest - 0.02) + 0.006) });
    k.lathe([[neckR * 1.35, yNeck - 0.035], [neckR * 1.45, yNeck - 0.01]], "secondary", { seg: 6 });
  }
  if (top === "rollneck") {
    k.chain([V(0, yNeck - 0.05, 0), neckEnd.clone().add(V(0, -0.015, 0))], [neckR * 1.55, neckR * 1.4], "primary", 6, { region: "torso" });
    k.lathe([[neckR * 1.5, yNeck - 0.03], [neckR * 1.68, yNeck + 0.01], [neckR * 1.5, yNeck + 0.03]], "primary", { seg: 6 });
  }
  if (top === "vest") {
    // puffer vest: stacked bulging rings over a secondary-coloured shirt
    const bands = 4;
    for (let i = 0; i < bands; i++) {
      const y0 = lerp(yHip - 0.01, yShoulder - 0.03, i / bands), y1 = lerp(yHip - 0.01, yShoulder - 0.03, (i + 1) / bands);
      const ym = (y0 + y1) / 2;
      k.lathe([[torsoAt(y0) * 1.12, y0], [torsoAt(ym) * 1.2 + 0.01, ym], [torsoAt(y1) * 1.12, y1]], "primary", { depth: depth * 1.04 + 0.06 });
    }
    k.lathe([[torsoAt(yShoulder - 0.03) * 1.12, yShoulder - 0.03], [neckR * 1.7, yNeck + 0.03]], "primary", { depth: depth * 1.04 + 0.06 });
    k.accent(new THREE.BoxGeometry(0.012, yShoulder - yHip, 0.01), { pos: V(0, (yShoulder + yHip) / 2 - 0.02, torsoFront(yWaist) * 1.06 + 0.035) });
  }
  if (top === "jumpsuit") {
    k.box(chest * 0.95, 0.11, 0.02, "secondary", V(0, yChest + 0.04, torsoFront(yChest + 0.04)));
    k.accent(new THREE.BoxGeometry(0.014, yChest - yHip, 0.01), { pos: V(0, (yChest + yHip) / 2 - 0.03, zipZ(yWaist)) });
  }
  if (top === "jacket" || top === "hoodie") {
    k.accent(new THREE.BoxGeometry(0.014, yShoulder - yHip - 0.06, 0.01), { pos: V(0, (yShoulder + yHip) / 2 - 0.04, zipZ(yWaist)) });
    k.lathe([[waist * 1.06 + 0.004, yHip + 0.01], [lerp(hip, waist, 0.4) * 1.1, yHip + 0.07]], "secondary", { depth: depth * 1.05 });
  }
  if (top === "jacket") k.lathe([[neckR * 1.35, yNeck - 0.05], [neckR * 1.75, yNeck + 0.06]], "secondary", { seg: 6 });
  if (top === "armour") {
    k.box(chest * 1.7, 0.2, 0.06, "primary", V(0, yChest + 0.01, torsoFront(yChest) - 0.01), new THREE.Euler(-0.1, 0, 0));
    k.accent(new THREE.BoxGeometry(chest * 0.5, 0.03, 0.02), { pos: V(0, yChest + 0.03, torsoFront(yChest) + 0.03) });
    for (let i = 0; i < 2; i++) k.box(waist * 1.5, 0.04, 0.03, "metal", V(0, yWaist - 0.02 - i * 0.055, torsoFront(yWaist - 0.02 - i * 0.055)));
  }
  if (top === "tank") k.accent(new THREE.BoxGeometry(chest * 1.1, 0.016, 0.012), { pos: V(0, yChest - 0.07, torsoFront(yChest - 0.07) + 0.002) });
  if (top === "coat") {
    k.lathe([[waist * 1.06, yWaist], [hip * 1.2, yCrotch], [hip * 1.55, yKnee - 0.04]], "primary", { depth: depth * 1.08, seg: 8, phiStart: Math.PI / 8 + Math.PI / 4, phiLen: (Math.PI * 6) / 4 });
    k.lathe([[neckR * 1.4, yNeck - 0.05], [neckR * 2.1, yNeck + 0.07]], "secondary", { seg: 6, phiStart: Math.PI / 6 + Math.PI / 3, phiLen: (Math.PI * 4) / 3 });
    k.lathe([[waist * 1.05, yWaist - 0.03], [waist * 1.05, yWaist + 0.03]], "secondary", { depth: depth * 1.04 });
  }
  if (p.bottom === "skirt" && top !== "coat") {
    k.lathe([[waist * 1.06, yWaist - 0.02], [hip * 1.18, yHip], [hip * 1.55, yKnee + 0.1]], "secondary", { depth: depth * 1.12, region: "skirt" });
    k.add(latheGeo([[hip * 1.555, yKnee + 0.1], [hip * 1.56, yKnee + 0.118]], 8, depth * 1.12), "accent", { flat: true });
  }
  if (has("belt")) {
    const by = yHip + 0.06, br = torsoAt(by) * 1.06;
    k.lathe([[br, by - 0.02], [br, by + 0.02]], "dark", { depth: depth * 1.04 });
    k.accent(new THREE.BoxGeometry(0.05, 0.035, 0.014), { pos: V(0, by, polyFrontZ(0, br, 8) * depth * 1.04 + bellyPush(by) + 0.004) });
  }
  if (has("collar")) k.lathe([[neckR * 1.25, yNeck - 0.01], [neckR * 1.55, yNeck + 0.025], [neckR * 1.3, yNeck + 0.045]], "metal", { seg: 6 });
  if (has("pauldron")) {
    k.add(new THREE.SphereGeometry(armR * 2.1, 5, 2, 0, Math.PI * 2, 0, Math.PI / 2), "secondary", { pos: V(shoulder + 0.005, yShoulder - 0.045, 0), rot: new THREE.Euler(0, 0, -0.4), scale: V(1, 0.75, 1) });
  }
  const back = -(chest * depth) - 0.02;
  if (has("backpack") && !has("jetpack")) {
    k.box(0.24, 0.3, 0.13, "prop", V(0, yChest - 0.04, back - 0.06), undefined, { region: "pack" });
    k.box(0.2, 0.12, 0.05, "prop", V(0, yChest - 0.1, back - 0.14), undefined, { region: "pack" });
    k.lathe([[0.06, 0], [0.065, 0.24]], "secondary", { pos: V(0, yChest + 0.1, back - 0.06), seg: 6, region: "pack" });
    for (const s of [-1, 1]) k.chain([V(s * shoulder * 0.5, yShoulder + 0.01, 0), V(s * chest * 0.55, yWaist + 0.06, torsoFront(yWaist + 0.06) + 0.006)], [0.016, 0.016], "dark", 4);
  }
  if (has("jetpack")) {
    k.box(0.22, 0.3, 0.09, "metal", V(0, yChest - 0.03, back - 0.025));
    for (const s of [-1, 1]) {
      k.chain([V(s * 0.085, yChest + 0.1, back - 0.08), V(s * 0.085, yChest - 0.17, back - 0.08)], [0.042, 0.046], "secondary", 6);
      k.accent(new THREE.ConeGeometry(0.036, 0.06, 6), { pos: V(s * 0.085, yChest - 0.2, back - 0.08) });
      k.chain([V(s * shoulder * 0.5, yShoulder + 0.01, 0), V(s * chest * 0.55, yWaist + 0.04, torsoFront(yWaist + 0.04) + 0.006)], [0.014, 0.014], "dark", 4);
    }
  }

  // ================================================================ HEAD (head space, unit head)
  k.matrix = Mhead;
  k.region = "head";
  const jaw = 0.07 + 0.03 * p.jaw - 0.01 * f + 0.01 * ch;
  const head: Profile = [[0.0, -0.14], [jaw, -0.122], [0.112, -0.03], [0.118, 0.04], [0.086, 0.13], [0.0, 0.155]];
  const HSEG = 6;
  k.add(latheGeo(head, HSEG, 1), "skin");
  const surfaceZ = (x: number, y: number) => polyFrontZ(x, radiusAt(head, y), HSEG);
  const front = (y: number) => surfaceZ(0, y);
  const beardFull = p.beard === "full";

  const decal = (mat: THREE.Material, dw: number, dh: number, cx: number, cy: number, flip: boolean, rot = 0, lift = 0.0015) => {
    const geo = new THREE.PlaneGeometry(dw, dh, 10, 2);
    const pos = geo.attributes.position, uv = geo.attributes.uv;
    const c = Math.cos(rot), sn = Math.sin(rot);
    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i), ly = pos.getY(i);
      const x = cx + lx * c - ly * sn, y = cy + lx * sn + ly * c;
      pos.setXYZ(i, x, y, surfaceZ(x, y) + lift);
      if (flip) uv.setX(i, 1 - uv.getX(i));
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(Mhead);
    k.group.add(mesh);
  };
  const eyeW = (0.034 + 0.013 * p.eyes + 0.008 * ch) / 0.64;
  const browW = 0.046 / 0.86;
  const browH = (browW / 4) * (1.7 + 1.5 * p.brow);
  for (const s of [-1, 1]) {
    decal(mats.eye, eyeW, eyeW / 2, s * 0.043, 0.0, s < 0);
    decal(mats.brow, browW, browH, s * 0.044, 0.03 + 0.004 * p.eyes, s < 0, s * (0.03 - 0.08 * f));
  }
  const mouthW = (0.04 + 0.012 * p.jaw) / 0.66;
  decal(mats.mouth, mouthW, (mouthW / 2) * (0.95 + 0.6 * p.lips), 0, -0.078, false, 0, beardFull ? 0.022 : 0.0015);

  // nose: one primitive, warm skin
  const noseY = -0.035;
  const nw = (0.018 + 0.014 * p.nose) * (1 - 0.2 * ch);
  const nz = front(noseY);
  if (p.noseStyle === "button") k.box(nw, 0.03, 0.026, "warm", V(0, noseY, nz + 0.006), new THREE.Euler(-0.2, 0, 0));
  else if (p.noseStyle === "wedge") k.add(new THREE.CylinderGeometry(0.001, nw * 0.75, 0.05, 3, 1), "warm", { pos: V(0, noseY + 0.004, nz + 0.004), rot: new THREE.Euler(-0.32, 0, 0) });
  else if (p.noseStyle === "round") k.add(new THREE.IcosahedronGeometry(nw * 0.7, 0), "warm", { pos: V(0, noseY - 0.006, nz + 0.005), scale: V(1, 0.85, 0.9) });
  else k.box(nw * 0.8, 0.055, 0.022, "warm", V(0, noseY + 0.006, nz + 0.008), new THREE.Euler(-0.28, 0, 0));

  // beard: chunky shapes in the hair colour
  k.region = "beard";
  if (beardFull) {
    k.lathe([[jaw * 1.14, -0.15], [0.112 * 1.06, -0.05], [0.112 * 1.0, -0.03]], "hair", { seg: 3, phiStart: -Math.PI / 2, phiLen: Math.PI });
    k.add(new THREE.ConeGeometry(0.06, 0.08, 4), "hair", { pos: V(0, -0.17, 0.055), rot: new THREE.Euler(Math.PI + 0.25, Math.PI / 4, 0) });
  }
  if (p.beard === "moustache" || beardFull) k.box(0.075, 0.02, 0.022, "hair", V(0, -0.058, front(-0.058) + (beardFull ? 0.014 : 0.006)), new THREE.Euler(0.1, 0, 0));
  if (p.beard === "goatee") k.add(new THREE.ConeGeometry(0.03, 0.06, 4), "hair", { pos: V(0, -0.13, front(-0.12) - 0.004), rot: new THREE.Euler(Math.PI - 0.35, Math.PI / 4, 0) });

  // hair
  k.region = "hair";
  buildHair(k, p.hair, head);

  // glasses / visor / headset
  k.region = undefined;
  if (has("glasses")) {
    for (const s of [-1, 1]) {
      k.add(new THREE.TorusGeometry(0.029, 0.0055, 3, 8), "dark", { pos: V(s * 0.045, 0.0, surfaceZ(s * 0.045, 0) + 0.012), rot: new THREE.Euler(0, s * 0.45, 0) });
      k.chain([V(s * 0.072, 0.01, surfaceZ(s * 0.07, 0) + 0.004), V(s * 0.118, 0.015, 0.0)], [0.004, 0.004], "dark", 4);
    }
    k.box(0.03, 0.006, 0.006, "dark", V(0, 0.01, front(0.01) + 0.012));
  }
  if (has("visor")) k.add(latheGeo([[0.118 * 1.07, -0.012], [0.118 * 1.08, 0.04]], 3, 1, -Math.PI / 2, Math.PI), "accent", { flat: true });
  if (has("headset")) {
    for (const s of [-1, 1]) k.chain([V(s * 0.135, 0, 0), V(s * 0.105, 0, 0)], [0.036, 0.036], "metal", 6);
    k.chain([V(-0.13, -0.02, 0.01), V(-0.06, -0.08, front(-0.08) + 0.02)], [0.006, 0.006], "dark", 4);
    k.accent(new THREE.IcosahedronGeometry(0.013, 0), { pos: V(-0.06, -0.08, front(-0.08) + 0.02) });
  }
  if (top === "hoodie") {
    k.lathe(head.slice(1, 5).map(([r, y]) => [r * 1.24, y] as [number, number]), "secondary", { depth: 1.12, pos: V(0, -0.03, -0.03), seg: 5, phiStart: Math.PI / 5, phiLen: (Math.PI * 8) / 5 });
  }

  // ================================================================ LEGS (world space)
  k.matrix = new THREE.Matrix4();
  const legX = hip * 0.52;
  let ground = Infinity;
  const ankles: V3[] = [];
  for (const [side, s] of [["L", 1], ["R", -1]] as const) {
    const lp = side === "L" ? pose.lL : pose.lR;
    const region = "leg" + side;
    k.region = region;
    const root = toWorld(V(s * legX * 0.5, yHip + 0.02, 0), Mspine);
    const hp = toWorld(V(s * legX, yCrotch - 0.03, 0), Mspine);
    const q1 = new THREE.Quaternion().setFromEuler(new THREE.Euler(-lp.flex, 0, s * lp.abd, "XYZ"));
    const d1 = V(0, -1, 0).applyQuaternion(q1);
    const axis = V(1, 0, 0).applyQuaternion(q1);
    const d2 = d1.clone().applyAxisAngle(axis, lp.knee);
    const thighLen = yCrotch - 0.03 - yKnee, shinLen = yKnee - (yAnkle + 0.02);
    const kn = hp.clone().addScaledVector(d1, thighLen);
    const an = kn.clone().addScaledVector(d2, shinLen);
    const mid = hp.clone().lerp(kn, 0.5);
    k.chain([root, hp, mid, kn, an], [thighR * 0.95, thighR, thighR * 0.86, thighR * 0.62, thighR * 0.4], [sThigh, sThigh, sLowThigh, sShin], 6, { region });
    if (p.bottom === "cargo") {
      k.box(0.05, 0.08, 0.07, "dark", hp.clone().lerp(kn, 0.4).add(V(s * thighR * 0.8, 0, 0.01)));
      k.box(thighR * 1.4, 0.05, 0.03, "secondary", kn.clone().add(V(0, 0, thighR * 0.58)));
    }
    if (p.bottom === "shorts") k.chain([mid.clone().addScaledVector(d1, -0.015), mid.clone().addScaledVector(d1, 0.03)], [thighR * 0.93, thighR * 0.9], legSlot, 6, { region });
    if (has("legwarmers")) k.chain([kn.clone().lerp(an, 0.2), kn.clone().lerp(an, 0.95)], [thighR * 0.62, thighR * 0.55], "accent", 6, { region: "warm" + side });
    ankles.push(an);
    ground = Math.min(ground, an.y - (yAnkle + 0.02));
    buildShoe(k, p.shoes, an, s, thighR);
  }

  // ================================================================ PROPS (world space)
  k.region = "prop";
  const R = hands.R, L = hands.L;
  const handQ = (h: typeof R) => new THREE.Quaternion().setFromUnitVectors(UP, h.dir.clone().negate());
  if (p.prop === "bag") {
    const top = R.pos.clone().add(V(0, -0.06, 0));
    k.box(0.2, 0.22, 0.06, "prop", top.clone().add(V(0, -0.11, 0.0)), new THREE.Euler(0, R.s * 0.2, 0));
    k.box(0.16, 0.03, 0.065, "secondary", top.clone().add(V(0, -0.06, 0)), new THREE.Euler(0, R.s * 0.2, 0));
    for (const o of [-0.06, 0.06]) k.chain([top.clone().add(V(o, 0, 0)), R.pos.clone().add(V(o * 0.3, 0.02, 0))], [0.007, 0.007], "dark", 4);
  }
  if (p.prop === "staff") {
    const base = V(R.pos.x, ground, R.pos.z);
    k.chain([base, R.pos.clone().add(V(0, 0.55, 0))], [0.016, 0.019], "prop", 5);
    k.add(new THREE.OctahedronGeometry(0.045, 0), "accent", { pos: R.pos.clone().add(V(0, 0.6, 0)), flat: true });
    k.chain([R.pos.clone().add(V(0, 0.5, 0)), R.pos.clone().add(V(-R.s * 0.06, 0.66, 0.02)), R.pos.clone().add(V(-R.s * 0.02, 0.7, 0.03))], [0.014, 0.012, 0.008], "prop", 4);
  }
  if (p.prop === "phone") {
    const q = handQ(R);
    k.box(0.05, 0.12, 0.032, "prop", R.pos.clone().addScaledVector(R.dir, -0.01), undefined, { quat: q });
    const tip = R.pos.clone().addScaledVector(R.dir, -0.07);
    k.chain([tip, tip.clone().addScaledVector(R.dir, -0.08)], [0.005, 0.004], "dark", 4);
    k.accent(new THREE.BoxGeometry(0.035, 0.03, 0.006), { pos: R.pos.clone().addScaledVector(R.dir, -0.03), quat: q });
  }
  if (p.prop === "cup") {
    k.add(new THREE.CylinderGeometry(0.034, 0.028, 0.08, 6), "white", { pos: R.pos.clone().add(V(0, 0.04, 0.02)) });
    k.add(new THREE.CylinderGeometry(0.036, 0.036, 0.015, 6), "prop", { pos: R.pos.clone().add(V(0, 0.085, 0.02)) });
  }
  if (p.prop === "datapad") {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.9, -R.s * 0.3, 0));
    const c = R.pos.clone().add(V(R.s * 0.06, 0.03, 0.02));
    k.box(0.16, 0.012, 0.11, "prop", c, undefined, { quat: q });
    k.accent(new THREE.BoxGeometry(0.13, 0.004, 0.085), { pos: c.clone().add(V(0, 0.006, 0)).applyMatrix4(new THREE.Matrix4().makeTranslation(0, 0, 0)), quat: q });
  }
  if (p.prop === "plant") {
    const c = L.pos.clone().lerp(R.pos, 0.5).add(V(0, 0.0, 0.03));
    k.chain([c.clone().add(V(0, -0.05, 0)), c.clone().add(V(0, 0.07, 0))], [0.07, 0.095], "prop", 6, { region: "pot" });
    k.region = "leaf";
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const tilt = 0.25 + (i % 3) * 0.15;
      k.add(new THREE.ConeGeometry(0.022, 0.26 + (i % 2) * 0.08, 3), "leaf", { pos: c.clone().add(V(Math.sin(a) * 0.04, 0.2, Math.cos(a) * 0.04)), rot: new THREE.Euler(Math.cos(a) * tilt, 0, -Math.sin(a) * tilt) });
    }
  }

  k.build(mats.body);

  // ground the character and set overall height
  const hs = (0.9 + 0.2 * p.height) * (1 - 0.3 * ch);
  k.group.scale.setScalar(hs);
  k.group.position.y = -ground * hs;
  k.group.userData.width = Math.max(shoulder + armR * 2, hip * 1.4) * hs;
  k.group.userData.headY = V(0, 0, 0).applyMatrix4(Mhead).y * hs + k.group.position.y;
  return k.group;
}

function buildHair(k: Kit, style: HairStyle, head: Profile) {
  if (style === "bald") return;
  const sc = style === "buzz" ? 1.035 : style === "curly" ? 1.12 : style === "bob" ? 1.1 : 1.075;
  const at = (y: number) => radiusAt(head, y) * sc;

  if (style === "mohawk") {
    for (let i = 0; i < 4; i++) {
      const a = -0.55 + i * 0.5;
      k.add(new THREE.ConeGeometry(0.035, 0.11, 4), "hair", { pos: V(0, Math.cos(a) * 0.145 + 0.02, Math.sin(a) * 0.12), rot: new THREE.Euler(a, 0, 0) });
    }
    return;
  }
  if (style === "afro") {
    k.add(new THREE.IcosahedronGeometry(0.168, 1), "hair", { pos: V(0, 0.11, -0.075), scale: V(1.06, 0.95, 1) });
    return;
  }
  const capY = style === "buzz" ? 0.065 : 0.055;
  k.lathe([[at(capY), capY], ...head.filter(([, y]) => y > capY).map(([r, y]) => [r * sc, y + 0.004] as [number, number])], "hair", { depth: sc, seg: 6 });
  const backLow = style === "buzz" ? -0.05 : -0.09;
  k.lathe([[at(backLow), backLow], ...head.filter(([, y]) => y > backLow && y < capY).map(([r, y]) => [r * sc, y] as [number, number]), [at(capY), capY]], "hair", { depth: sc, seg: 3, phiStart: Math.PI / 2, phiLen: Math.PI });

  if (style === "short") k.box(0.14, 0.035, 0.05, "hair", V(0.015, 0.1, 0.09), new THREE.Euler(0.55, 0, -0.12));
  if (style === "quiff") k.add(wedgeGeo(0.17, 0.09, 0.16), "hair", { pos: V(0, 0.15, 0.04), rot: new THREE.Euler(-0.35, 0, 0) });
  if (style === "bob") {
    // sides + back to the jaw, open at the face, with a fringe
    k.lathe([[0.135, -0.1], [at(-0.03) * 1.04, -0.03], [at(0.04), 0.04], [at(capY), capY]], "hair", { seg: 5, phiStart: Math.PI / 6 + 0.12, phiLen: (Math.PI * 10) / 6 - 0.24 });
    k.box(0.2, 0.045, 0.05, "hair", V(0, 0.085, 0.095), new THREE.Euler(0.4, 0, 0));
  }
  if (style === "long") {
    k.box(0.22, 0.32, 0.06, "hair", V(0, -0.11, -0.09), new THREE.Euler(-0.1, 0, 0));
    for (const s of [-1, 1]) k.box(0.045, 0.26, 0.09, "hair", V(s * 0.118, -0.07, -0.01), new THREE.Euler(0, 0, s * 0.05));
    k.box(0.19, 0.035, 0.05, "hair", V(0, 0.1, 0.09), new THREE.Euler(0.55, 0, 0));
  }
  if (style === "ponytail") k.chain([V(0, 0.08, -0.12), V(0, -0.04, -0.17), V(0, -0.2, -0.16)], [0.042, 0.034, 0.012], "hair", 5);
  if (style === "bun") k.add(new THREE.IcosahedronGeometry(0.065, 0), "hair", { pos: V(0, 0.13, -0.08) });
  if (style === "topknot") {
    k.add(new THREE.IcosahedronGeometry(0.07, 0), "hair", { pos: V(0, 0.22, -0.01), scale: V(1, 1.15, 1) });
    k.add(new THREE.CylinderGeometry(0.035, 0.045, 0.04, 6), "accent", { pos: V(0, 0.16, -0.005), flat: true });
  }
  if (style === "curly") {
    const pts = [[0, 0.15, 0], [0.09, 0.1, 0.02], [-0.09, 0.1, 0.02], [0.06, 0.08, -0.1], [-0.06, 0.08, -0.1], [0, 0.02, -0.12]];
    for (const [x, y, z] of pts) k.add(new THREE.IcosahedronGeometry(0.075, 0), "hair", { pos: V(x, y, z) });
  }
  if (style === "locs") {
    for (let i = 0; i < 6; i++) {
      const a = Math.PI * 0.6 + (i / 5) * Math.PI * 0.8;
      const x = Math.sin(a) * 0.11, z = Math.cos(a) * 0.11;
      k.chain([V(x, 0.04, z), V(x * 1.35, -0.2 - (i % 2) * 0.04, z * 1.35 - 0.02)], [0.018, 0.013], "hair", 4);
    }
  }
}

function buildShoe(k: Kit, shoe: Shoe, an: V3, s: number, thighR: number) {
  const r = thighR * 0.42;
  const y0 = an.y - 0.095; // sole
  const yaw = new THREE.Euler(0, s * 0.12, 0);
  const region = "shoe" + s;
  if (shoe === "boots") {
    k.chain([V(an.x, an.y + 0.14, an.z), V(an.x, y0 + 0.05, an.z)], [r * 1.2, r * 1.3], "dark", 6, { region });
    k.add(wedgeGeo(0.1, 0.08, 0.2), "dark", { pos: V(an.x, y0 + 0.04, an.z + 0.04), rot: yaw, region });
    k.add(new THREE.BoxGeometry(0.104, 0.016, 0.205), "accent", { pos: V(an.x, y0 + 0.008, an.z + 0.04), rot: yaw, flat: true });
  } else if (shoe === "mag-boots") {
    k.chain([V(an.x, an.y + 0.2, an.z), V(an.x, y0 + 0.06, an.z)], [r * 1.45, r * 1.55], "metal", 6, { region });
    k.add(wedgeGeo(0.12, 0.09, 0.22), "metal", { pos: V(an.x, y0 + 0.045, an.z + 0.04), rot: yaw, region });
    k.add(new THREE.BoxGeometry(0.02, 0.06, 0.04), "accent", { pos: V(an.x + s * (r * 1.5 + 0.004), an.y + 0.12, an.z), flat: true });
  } else {
    k.add(wedgeGeo(0.09, 0.065, 0.185), "secondary", { pos: V(an.x, y0 + 0.034, an.z + 0.04), rot: yaw, region });
    k.add(new THREE.BoxGeometry(0.094, 0.016, 0.19), "white", { pos: V(an.x, y0 + 0.008, an.z + 0.04), rot: yaw });
  }
}
