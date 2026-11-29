import * as THREE from "three";
import { paintGeometry, Slot } from "./palette";
import type { BrowStyle, EyeStyle, MouthStyle } from "./face";

export const HAIR_STYLES = ["bald", "buzz", "short", "long", "ponytail", "curly", "bun", "mohawk", "locs"] as const;
export const TOPS = ["jumpsuit", "jacket", "armour", "tank", "coat", "hoodie"] as const;
export const BOTTOMS = ["pants", "cargo", "skirt", "shorts", "leggings"] as const;
export const SHOES = ["boots", "mag-boots", "sneakers"] as const;
export const NOSE_STYLES = ["button", "wedge", "round", "long"] as const;
export type NoseStyle = (typeof NOSE_STYLES)[number];
export const ACCESSORIES = ["visor", "headset", "jetpack", "pauldron", "belt", "gloves", "collar"] as const;

export type HairStyle = (typeof HAIR_STYLES)[number];
export type Top = (typeof TOPS)[number];
export type Bottom = (typeof BOTTOMS)[number];
export type Shoe = (typeof SHOES)[number];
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

const UP = new THREE.Vector3(0, 1, 0);
const lerp = THREE.MathUtils.lerp;

class Kit {
  group = new THREE.Group();
  constructor(private mat: THREE.Material) {}

  add(geo: THREE.BufferGeometry, slot: Slot, opts: { pos?: THREE.Vector3Like; rot?: THREE.Euler; scale?: THREE.Vector3Like; v?: [number, number] } = {}) {
    const g = paintGeometry(geo, slot, opts.v);
    const m = new THREE.Mesh(g, this.mat);
    if (opts.pos) m.position.copy(opts.pos as THREE.Vector3);
    if (opts.rot) m.rotation.copy(opts.rot);
    if (opts.scale) m.scale.copy(opts.scale as THREE.Vector3);
    m.castShadow = true;
    m.receiveShadow = true;
    this.group.add(m);
    return m;
  }

  /** Octagonal lathe with a flat face to the front, depth-scaled on z. */
  lathe(profile: [number, number][], slot: Slot, depth = 1, pos = new THREE.Vector3(), seg = 8, phiStart = Math.PI / seg, phiLen = Math.PI * 2, v?: [number, number]) {
    const pts = profile.map(([r, y]) => new THREE.Vector2(Math.max(0.0001, r), y));
    const geo = new THREE.LatheGeometry(pts, seg, phiStart, phiLen);
    return this.add(geo, slot, { pos, scale: new THREE.Vector3(1, 1, depth), v });
  }

  /** Tapered low-poly cylinder between two points. */
  limb(a: THREE.Vector3, b: THREE.Vector3, ra: number, rb: number, slot: Slot, seg = 6, v?: [number, number]) {
    const dir = new THREE.Vector3().subVectors(a, b);
    const len = dir.length();
    const geo = new THREE.CylinderGeometry(ra, rb, len, seg, 1);
    const m = this.add(geo, slot, { v });
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(UP, dir.normalize());
    return m;
  }

  joint(p: THREE.Vector3, r: number, slot: Slot) {
    return this.add(new THREE.IcosahedronGeometry(r, 0), slot, { pos: p });
  }

  box(w: number, h: number, d: number, slot: Slot, pos: THREE.Vector3Like, rot?: THREE.Euler, v?: [number, number]) {
    return this.add(new THREE.BoxGeometry(w, h, d), slot, { pos, rot, v });
  }
}

/** Interpolate a lathe profile's radius at height y. */
function radiusAt(profile: [number, number][], y: number) {
  for (let i = 0; i < profile.length - 1; i++) {
    const [r0, y0] = profile[i];
    const [r1, y1] = profile[i + 1];
    if (y >= y0 && y <= y1) return lerp(r0, r1, (y - y0) / (y1 - y0 || 1));
  }
  return profile[profile.length - 1][0];
}
const FLAT = Math.cos(Math.PI / 8); // distance to flat face on an octagon

/** z of the front of an 8-sided lathe (flat face forward) at (x, radius r). */
function octFrontZ(x: number, r: number) {
  const verts: [number, number][] = [];
  for (let i = 0; i < 8; i++) {
    const a = Math.PI / 8 + (i * Math.PI) / 4;
    verts.push([r * Math.sin(a), r * Math.cos(a)]);
  }
  // front facets: vertices with z > 0, ordered by x
  const front = verts.filter(([, z]) => z > 0).sort((a, b) => a[0] - b[0]);
  const cx = THREE.MathUtils.clamp(x, front[0][0], front[front.length - 1][0]);
  for (let i = 0; i < front.length - 1; i++) {
    const [x0, z0] = front[i];
    const [x1, z1] = front[i + 1];
    if (cx >= x0 && cx <= x1) return lerp(z0, z1, (cx - x0) / (x1 - x0));
  }
  return r * FLAT;
}

export interface Materials {
  body: THREE.Material;
  eye: THREE.Material;
  brow: THREE.Material;
  mouth: THREE.Material;
}

export function buildCharacter(p: CharacterParams, mats: Materials): THREE.Group {
  const k = new Kit(mats.body);
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const f = p.frame;
  const w = p.weight;
  const m = p.muscle;
  const has = (a: Accessory) => p.accessories.includes(a);

  // ---------- proportions ----------
  const shoulder = 0.2 - 0.035 * f + 0.035 * m + 0.015 * w;
  const hip = 0.135 + 0.035 * f + 0.045 * w;
  const waist = 0.12 - 0.02 * f + 0.075 * w + 0.01 * m;
  const chest = 0.15 - 0.01 * f + 0.04 * w + 0.03 * m;
  const depth = 0.66 + 0.18 * w + 0.04 * m;
  const neckR = 0.042 + 0.01 * m - 0.006 * f + 0.008 * w;

  const yAnkle = 0.09, yKnee = 0.5, yHip = 0.9, yWaist = 1.06, yChest = 1.25, yShoulder = 1.39, yNeck = 1.47;

  // ---------- slot assignment by outfit ----------
  const top = p.top;
  const sTorso: Slot = top === "armour" ? "secondary" : "primary";
  const sUpperArm: Slot = top === "tank" ? "skin" : "primary";
  const sForearm: Slot = top === "tank" || top === "armour" ? "skin" : top === "coat" ? "primary" : "primary";
  const sHand: Slot = has("gloves") ? "dark" : "skin";
  const legSlot: Slot = top === "jumpsuit" ? "primary" : p.bottom === "leggings" ? "dark" : "secondary";
  const sThigh: Slot = p.bottom === "skirt" ? "dark" : legSlot;
  const sShin: Slot = p.bottom === "shorts" ? "skin" : p.bottom === "skirt" ? "dark" : legSlot;

  // ---------- torso ----------
  const torsoProfile: [number, number][] = [
    [0.0, yHip - 0.06],
    [hip * 0.85, yHip - 0.04],
    [hip, yHip + 0.04],
    [lerp(hip, waist, 0.6), yWaist - 0.04],
    [waist, yWaist],
    [chest, yChest],
    [shoulder * 0.92, yShoulder],
    [neckR * 1.8, yNeck - 0.02],
    [0.0, yNeck],
  ];
  // pelvis uses leg colour, upper torso uses top colour
  const split = top === "jumpsuit" || top === "coat" ? 0 : 3;
  if (split) {
    k.lathe(torsoProfile.slice(0, split + 1), legSlot, depth);
    k.lathe([[0, torsoProfile[split][1]], ...torsoProfile.slice(split)], sTorso, depth);
  } else {
    k.lathe(torsoProfile, sTorso, depth);
  }

  // bust
  const bust = THREE.MathUtils.clamp((f - 0.35) / 0.65, 0, 1) * (0.7 + 0.5 * w);
  if (bust > 0.05) {
    for (const s of [-1, 1]) {
      k.add(new THREE.SphereGeometry(0.06 * (0.6 + 0.4 * bust), 6, 4), sTorso, {
        pos: V(s * chest * 0.4, yChest - 0.035, chest * depth * FLAT * 0.62),
        scale: V(1, 0.9, 0.55 + 0.5 * bust),
      });
    }
  }

  // neck
  k.limb(V(0, yNeck + 0.06, 0), V(0, yNeck - 0.04, 0), neckR, neckR * 1.15, "skin");

  // ---------- head ----------
  const hy = 1.62;
  const jaw = 0.07 + 0.025 * p.jaw - 0.008 * f;
  const headProfile: [number, number][] = [
    [0.0, -0.125],
    [0.04, -0.12],
    [jaw, -0.085],
    [0.094, -0.03],
    [0.1, 0.02],
    [0.095, 0.07],
    [0.068, 0.115],
    [0.0, 0.135],
  ];
  const headDepth = 1.08;
  k.lathe(headProfile, "skin", headDepth, V(0, hy, 0), 8, Math.PI / 8, Math.PI * 2, [0.3, 0.85]);
  const surfaceZ = (x: number, y: number) => octFrontZ(x, radiusAt(headProfile, y)) * headDepth;
  const front = (y: number) => surfaceZ(0, y);

  /** Textured plane bent to sit just above the head surface. */
  const decal = (mat: THREE.Material, w: number, h: number, cx: number, cy: number, flip: boolean, rot = 0) => {
    const geo = new THREE.PlaneGeometry(w, h, 10, 2);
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
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(0, hy, 0);
    mesh.receiveShadow = true;
    k.group.add(mesh);
  };

  // eyes + brows: PNG planes. Art has the outer corner at +x, so mirror the -x side.
  const eyeY = 0.012;
  const eyeW = (0.03 + 0.012 * p.eyes) / 0.64;
  const browW = 0.04 / 0.86;
  const browH = (browW / 4) * (1.7 + 1.5 * p.brow);
  for (const s of [-1, 1]) {
    decal(mats.eye, eyeW, eyeW / 2, s * 0.037, eyeY, s < 0);
    decal(mats.brow, browW, browH, s * 0.038, eyeY + 0.024 + 0.004 * p.eyes, s < 0, s * (0.03 - 0.08 * f));
    // ears
    k.box(0.018, 0.045, 0.03, "skin", V(s * 0.098, hy - 0.005, 0), undefined, [0.05, 0.4]);
  }

  // mouth: PNG plane tinted with a deeper warm skin tone
  const mouthY = -0.07;
  const mouthW = (0.034 + 0.01 * p.jaw) / 0.66;
  decal(mats.mouth, mouthW, (mouthW / 2) * (0.95 + 0.6 * p.lips), 0, mouthY, false);

  // nose: one simple primitive in the warm skin slot
  const noseY = -0.03;
  const nw = 0.016 + 0.012 * p.nose;
  const nz = front(noseY);
  const noseOpts = { v: [0.35, 0.75] as [number, number] };
  if (p.noseStyle === "button") {
    k.add(new THREE.BoxGeometry(nw, 0.028, 0.022), "warm", { ...noseOpts, pos: V(0, hy + noseY, nz + 0.006), rot: new THREE.Euler(-0.2, 0, 0) });
  } else if (p.noseStyle === "wedge") {
    // triangular prism: ridge forward, wide at the bottom
    const g = new THREE.CylinderGeometry(0.001, nw * 0.75, 0.045, 3, 1);
    k.add(g, "warm", { ...noseOpts, pos: V(0, hy + noseY + 0.004, nz + 0.004), rot: new THREE.Euler(-0.32, 0, 0), scale: V(1, 1, 1.1) });
  } else if (p.noseStyle === "round") {
    k.add(new THREE.IcosahedronGeometry(nw * 0.7, 0), "warm", { ...noseOpts, pos: V(0, hy + noseY - 0.006, nz + 0.004), scale: V(1, 0.85, 0.9) });
  } else {
    k.add(new THREE.BoxGeometry(nw * 0.8, 0.05, 0.02), "warm", { ...noseOpts, pos: V(0, hy + noseY + 0.006, nz + 0.007), rot: new THREE.Euler(-0.28, 0, 0) });
  }

  // ---------- hair ----------
  buildHair(k, p.hair, hy, headProfile, headDepth);

  // ---------- arms ----------
  const armR = 0.042 + 0.018 * w + 0.018 * m - 0.006 * f;
  const spread = 0.2; // A-pose
  for (const s of [-1, 1]) {
    const sh = V(s * shoulder, yShoulder - 0.02, 0);
    const el = V(s * (shoulder + 0.3 * Math.sin(spread)), sh.y - 0.3 * Math.cos(spread), -0.01);
    const wr = V(s * (shoulder + 0.56 * Math.sin(spread * 1.05)), sh.y - 0.56 * Math.cos(spread), 0.02);
    const hand = V(s * (shoulder + 0.605 * Math.sin(spread * 1.05)), sh.y - 0.605 * Math.cos(spread), 0.022);
    k.joint(sh, armR * 1.15, sUpperArm === "skin" ? "skin" : sUpperArm);
    k.limb(sh, el, armR, armR * 0.85, sUpperArm);
    k.joint(el, armR * 0.85, sForearm);
    k.limb(el, wr, armR * 0.85, armR * 0.62, sForearm);
    k.add(new THREE.BoxGeometry(0.05, 0.09, 0.03), sHand, { pos: hand, rot: new THREE.Euler(0, 0, s * spread) });
    // cuffs / bracers
    if (top === "armour") k.limb(V(wr.x - s * 0.02, wr.y + 0.13, wr.z), wr, armR * 0.95, armR * 0.78, "metal");
    if (top === "jumpsuit" || top === "jacket" || top === "hoodie") k.limb(V(wr.x - s * 0.004, wr.y + 0.03, wr.z), wr, armR * 0.7, armR * 0.68, "secondary");
    if (top === "jumpsuit") k.limb(sh.clone().add(V(0, 0, armR * 0.9)), el.clone().add(V(0, 0, armR * 0.8)), 0.006, 0.006, "accent", 4);
  }

  // ---------- legs ----------
  const thighR = 0.072 + 0.035 * w + 0.012 * m + 0.008 * f;
  const legX = hip * 0.55;
  for (const s of [-1, 1]) {
    const hp = V(s * legX, yHip, 0);
    const kn = V(s * (legX * 0.85), yKnee, 0.01);
    const an = V(s * (legX * 0.8), yAnkle, -0.01);
    k.limb(hp, kn, thighR, thighR * 0.68, sThigh);
    k.joint(kn, thighR * 0.68, sShin);
    k.limb(kn, an, thighR * 0.68, thighR * 0.45, sShin);
    if (p.bottom === "cargo") {
      k.box(0.05, 0.08, 0.06, "dark", V(s * (legX + thighR * 0.75), lerp(yHip, yKnee, 0.45), 0.01));
      k.box(0.09, 0.05, 0.03, "secondary", V(kn.x, kn.y, kn.z + thighR * 0.62), undefined, [0.1, 0.5]);
    }
    if (top === "jumpsuit" || p.bottom === "pants") k.limb(V(hp.x + s * thighR * 0.92, hp.y, 0), V(kn.x + s * thighR * 0.64, kn.y, kn.z), 0.006, 0.006, "accent", 4);
    if (p.bottom === "shorts") k.limb(V(kn.x, kn.y + 0.1, kn.z), V(kn.x, kn.y + 0.06, kn.z), thighR * 0.8, thighR * 0.77, "primary");
    buildShoe(k, p.shoes, an, s, thighR);
  }

  // ---------- garments / add-ons ----------
  const torsoFront = (y: number) => radiusAt(torsoProfile, y) * FLAT * depth;
  if (top === "jumpsuit") {
    k.box(chest * 0.9, 0.12, 0.02, "secondary", V(0, yChest + 0.02, torsoFront(yChest + 0.02) + 0.005 + bust * 0.03));
    k.box(0.012, yChest - yWaist, 0.012, "accent", V(0, (yChest + yWaist) / 2 - 0.04, torsoFront(yWaist) + 0.006));
  }
  if (top === "jacket" || top === "hoodie") {
    k.box(0.012, yShoulder - yHip, 0.012, "accent", V(0, (yShoulder + yHip) / 2 - 0.02, torsoFront(yWaist) + 0.006 + bust * 0.02));
    k.lathe([[waist * 1.08, yHip], [waist * 1.12, yHip + 0.06]], "secondary", depth * 1.02);
  }
  if (top === "jacket") k.lathe([[neckR * 1.5, yNeck - 0.04], [neckR * 1.8, yNeck + 0.06]], "secondary", 1.05);
  if (top === "hoodie") {
    k.lathe(headProfile.slice(1, 7).map(([r, y]) => [r * 1.2, y]), "secondary", headDepth * 1.1, V(0, hy - 0.02, -0.035), 10, Math.PI * 0.28, Math.PI * 1.44);
    for (const s of [-1, 1]) k.limb(V(s * 0.04, yNeck - 0.01, torsoFront(yChest) * 0.95), V(s * 0.045, yChest - 0.08, torsoFront(yChest) + 0.02), 0.005, 0.005, "accent", 4);
  }
  if (top === "armour") {
    k.box(chest * 1.5, 0.2, 0.05, "primary", V(0, yChest, torsoFront(yChest) - 0.005 + bust * 0.04), new THREE.Euler(-0.08, 0, 0));
    k.box(chest * 0.4, 0.03, 0.02, "accent", V(0, yChest + 0.02, torsoFront(yChest) + 0.03 + bust * 0.04));
    for (let i = 0; i < 3; i++) k.box(waist * 1.2, 0.035, 0.03, "metal", V(0, yWaist - 0.03 - i * 0.045, torsoFront(yWaist - 0.03 - i * 0.045) + 0.005));
  }
  if (top === "tank") k.box(chest * 1.2, 0.015, 0.012, "accent", V(0, yChest - 0.06, torsoFront(yChest - 0.06) + 0.004 + bust * 0.04));
  if (top === "coat") {
    k.lathe([[waist * 1.08, yWaist], [hip * 1.2, yHip], [hip * 1.45, yKnee - 0.05]], "primary", depth * 1.05, undefined, 8, Math.PI * 0.1, Math.PI * 1.8);
    k.lathe([[neckR * 1.5, yNeck - 0.04], [neckR * 2.1, yNeck + 0.08]], "secondary", 1.1, undefined, 8, Math.PI * 0.25, Math.PI * 1.5);
    k.lathe([[waist * 1.06, yWaist - 0.03], [waist * 1.06, yWaist + 0.03]], "secondary", depth * 1.03);
  }
  if (p.bottom === "skirt" && top !== "coat") {
    k.lathe([[waist * 1.08, yWaist - 0.02], [hip * 1.15, yHip], [hip * 1.4, yKnee + 0.12]], "secondary", depth * 1.05);
    k.lathe([[hip * 1.405, yKnee + 0.12], [hip * 1.41, yKnee + 0.135]], "accent", depth * 1.05);
  }

  // accessories
  if (has("belt")) {
    k.lathe([[waist * 1.08, yHip + 0.07], [waist * 1.08, yHip + 0.11]], "dark", depth * 1.03);
    k.box(0.05, 0.035, 0.015, "accent", V(0, yHip + 0.09, waist * 1.08 * FLAT * depth * 1.03 + 0.006));
  }
  if (has("collar")) k.lathe([[neckR * 1.2, yNeck], [neckR * 1.5, yNeck + 0.03], [neckR * 1.3, yNeck + 0.05]], "metal", 1);
  if (has("pauldron")) {
    const pd = k.add(new THREE.SphereGeometry(armR * 2.1, 6, 3, 0, Math.PI * 2, 0, Math.PI / 2), "secondary", { pos: V(-shoulder - 0.005, yShoulder - 0.035, 0), rot: new THREE.Euler(0, 0, 0.35) });
    pd.scale.set(1, 0.8, 1);
    k.box(0.04, 0.01, 0.03, "accent", V(-shoulder - 0.05, yShoulder - 0.0, armR * 1.6), new THREE.Euler(0, 0, 0.35));
  }
  if (has("jetpack")) {
    const back = -(chest * depth * FLAT) - 0.04;
    k.box(0.22, 0.3, 0.08, "metal", V(0, yChest - 0.03, back));
    for (const s of [-1, 1]) {
      k.limb(V(s * 0.085, yChest + 0.1, back - 0.05), V(s * 0.085, yChest - 0.17, back - 0.05), 0.04, 0.045, "secondary");
      k.add(new THREE.ConeGeometry(0.035, 0.06, 6), "accent", { pos: V(s * 0.085, yChest - 0.2, back - 0.05) });
    }
    for (const s of [-1, 1]) k.limb(V(s * shoulder * 0.6, yShoulder, 0), V(s * chest * 0.5, yWaist + 0.04, torsoFront(yChest) * 0.95 + bust * 0.03), 0.012, 0.012, "dark", 4);
  }
  if (has("visor")) {
    k.lathe([[0.1 * 1.1, -0.01], [0.1 * 1.12, 0.042]], "accent", headDepth, V(0, hy + 0.0, 0), 10, -Math.PI * 0.45, Math.PI * 0.9);
    k.lathe([[0.1 * 1.09, 0.042], [0.1 * 1.09, 0.052]], "metal", headDepth, V(0, hy, 0), 10, Math.PI * 0.5, Math.PI);
  }
  if (has("headset")) {
    for (const s of [-1, 1]) k.limb(V(s * 0.125, hy, 0), V(s * 0.1, hy, 0), 0.035, 0.035, "metal", 6);
    k.limb(V(-0.12, hy - 0.01, 0.01), V(-0.06, hy - 0.07, front(-0.07) + 0.02), 0.005, 0.005, "dark", 4);
    k.joint(V(-0.06, hy - 0.07, front(-0.07) + 0.02), 0.012, "accent");
    k.add(new THREE.CylinderGeometry(0.004, 0.004, 0.06, 4), "dark", { pos: V(0.125, hy + 0.05, 0) });
    k.joint(V(0.125, hy + 0.085, 0), 0.008, "accent");
  }

  // overall height scale
  const hs = 0.92 + 0.16 * p.height;
  k.group.scale.set(lerp(1, hs, 0.4), hs, lerp(1, hs, 0.4));
  return k.group;
}

function buildHair(k: Kit, style: HairStyle, hy: number, head: [number, number][], hd: number) {
  if (style === "bald") return;
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const scale = style === "buzz" ? 1.04 : style === "curly" ? 1.14 : 1.09;
  const capY = style === "buzz" ? 0.06 : 0.05;
  const cap = [[radiusAt(head, capY), capY] as [number, number], ...head.filter(([, y]) => y > capY)].map(
    ([r, y]) => [r * scale, y + 0.004] as [number, number]
  );
  if (style === "mohawk") {
    // shaved sides (slightly darker skin band) + crest
    for (let i = 0; i < 6; i++) {
      const a = -0.5 + i * 0.45;
      const y = Math.cos(a) * 0.13;
      const z = Math.sin(a) * 0.12;
      k.add(new THREE.ConeGeometry(0.03, 0.09, 4), "hair", { pos: V(0, hy + y + 0.02, z), rot: new THREE.Euler(a, 0, 0) });
    }
    return;
  }
  // cap: back section lower, fringe at front
  k.lathe(cap, "hair", hd * 1.03, V(0, hy, -0.004));
  if (style !== "buzz") {
    k.lathe(head.slice(2, 6).map(([r, y]) => [r * scale, y] as [number, number]), "hair", hd * 1.03, V(0, hy, -0.006), 8, Math.PI * 0.7, Math.PI * 0.6);
  }
  if (style === "short") {
    k.box(0.11, 0.03, 0.04, "hair", V(0.02, hy + 0.085, 0.085), new THREE.Euler(0.4, 0, -0.15));
  }
  if (style === "long") {
    k.box(0.2, 0.28, 0.05, "hair", V(0, hy - 0.08, -0.085), new THREE.Euler(-0.12, 0, 0));
    for (const s of [-1, 1]) k.box(0.04, 0.22, 0.08, "hair", V(s * 0.1, hy - 0.05, -0.01));
    k.box(0.17, 0.03, 0.04, "hair", V(0, hy + 0.085, 0.085), new THREE.Euler(0.5, 0, 0));
  }
  if (style === "ponytail") {
    k.limb(V(0, hy + 0.08, -0.11), V(0, hy - 0.16, -0.16), 0.035, 0.012, "hair", 5);
    k.joint(V(0, hy + 0.08, -0.11), 0.03, "dark");
  }
  if (style === "bun") k.add(new THREE.IcosahedronGeometry(0.055, 0), "hair", { pos: V(0, hy + 0.11, -0.08) });
  if (style === "curly") {
    // coily / afro volume from a cluster of low-poly puffs
    const pts = [
      [0, 0.13, -0.01], [0.07, 0.11, 0.03], [-0.07, 0.11, 0.03], [0.1, 0.06, -0.04], [-0.1, 0.06, -0.04],
      [0.05, 0.1, -0.08], [-0.05, 0.1, -0.08], [0, 0.06, -0.11], [0.09, 0.0, -0.07], [-0.09, 0.0, -0.07], [0, 0.12, 0.06],
    ];
    for (const [x, y, z] of pts) k.add(new THREE.IcosahedronGeometry(0.058, 0), "hair", { pos: V(x * 1.05, hy + y, z) });
  }
  if (style === "locs") {
    for (let i = 0; i < 9; i++) {
      const a = Math.PI * 0.55 + (i / 8) * Math.PI * 0.9;
      const x = Math.sin(a) * 0.1, z = Math.cos(a) * 0.1;
      k.limb(V(x, hy + 0.04, z), V(x * 1.4, hy - 0.2 - (i % 2) * 0.04, z * 1.4 - 0.02), 0.014, 0.011, "hair", 4);
    }
  }
}

function buildShoe(k: Kit, shoe: Shoe, an: THREE.Vector3, s: number, thighR: number) {
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  if (shoe === "boots") {
    k.limb(V(an.x, an.y + 0.17, an.z), V(an.x, 0.04, an.z), thighR * 0.55, thighR * 0.6, "dark");
    k.box(0.09, 0.07, 0.2, "dark", V(an.x, 0.035, an.z + 0.04));
    k.box(0.095, 0.015, 0.205, "accent", V(an.x, 0.008, an.z + 0.04));
  } else if (shoe === "mag-boots") {
    k.limb(V(an.x, an.y + 0.2, an.z), V(an.x, 0.05, an.z), thighR * 0.7, thighR * 0.72, "metal");
    k.box(0.11, 0.08, 0.22, "metal", V(an.x, 0.04, an.z + 0.04));
    k.box(0.115, 0.02, 0.06, "accent", V(an.x, 0.05, an.z + 0.12));
    k.box(0.02, 0.06, 0.04, "accent", V(an.x + s * 0.045 * 1.25, an.y + 0.12, an.z));
  } else {
    k.box(0.085, 0.06, 0.19, "secondary", V(an.x, 0.03, an.z + 0.04), undefined, [0.4, 0.95]);
    k.box(0.09, 0.015, 0.195, "metal", V(an.x, 0.008, an.z + 0.04));
    k.box(0.087, 0.012, 0.05, "accent", V(an.x, 0.045, an.z + 0.1));
  }
}
