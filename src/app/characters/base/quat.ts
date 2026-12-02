import * as THREE from "three";
import { GLTFLoader, GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { HumanParams, HumanMesh, Part } from "./human";

/**
 * Adapted CC0 base meshes (Quaternius "Universal Base Characters", Regular
 * male/female, simplified to low poly). At build time we:
 *  1. pose the rig into the reference A-pose (arms down, slight elbow bend)
 *  2. bake the skinned mesh to static, flat-shaded triangles
 *  3. shape the body type by pushing each vertex away from / towards the bones
 *     it is weighted to (weight, muscle, shoulder width), then scale to height
 */
const cache: Record<string, Promise<GLTF>> = {};
export function loadBase(url: string) {
  cache[url] ??= new GLTFLoader().loadAsync(url);
  return cache[url];
}
/** URL for a base mesh: from a folder, or from a map of name -> URL (e.g. data: URLs). */
export const baseUrl = (dir: string | Record<string, string>, sex: number, detail: HumanParams["detail"]) => {
  const name = `${sex < 0.5 ? "male" : "female"}-${detail === "medium" ? "medium" : "high"}`;
  return typeof dir === "string" ? `${dir}${name}.glb` : dir[name];
};

const V = () => new THREE.Vector3();
const base = (name: string) => name.replace(/_(l|r)$/, "");

/** Rotate a bone by a world-space rotation. */
function rotateWorld(bone: THREE.Object3D, axis: THREE.Vector3, angle: number) {
  bone.updateWorldMatrix(true, false);
  const q = new THREE.Quaternion().setFromAxisAngle(axis, angle);
  const pw = bone.parent ? bone.parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion();
  const bw = bone.getWorldQuaternion(new THREE.Quaternion());
  bone.quaternion.copy(pw.invert().multiply(q.multiply(bw)));
  bone.updateWorldMatrix(false, true);
}

const CHILD_PREF: Record<string, string> = { spine_03: "neck_01", pelvis: "spine_01", hand: "middle_01", foot: "ball" };

export function buildFromBase(gltf: GLTF, p: HumanParams): HumanMesh {
  const scene = cloneSkinned(gltf.scene) as THREE.Object3D;
  scene.updateMatrixWorld(true);
  const bones: Record<string, THREE.Bone> = {};
  scene.traverse((o) => {
    if ((o as THREE.Bone).isBone) bones[o.name] = o as THREE.Bone;
  });

  // ---- A-pose (arms ~26 degrees from the body, like the reference) ----
  const Z = new THREE.Vector3(0, 0, 1);
  for (const s of ["l", "r"]) {
    const ua = bones[`upperarm_${s}`], la = bones[`lowerarm_${s}`], cl = bones[`clavicle_${s}`];
    if (!ua) continue;
    const side = Math.sign(ua.getWorldPosition(V()).x) || 1;
    if (cl) rotateWorld(cl, Z, -side * 0.12);
    rotateWorld(ua, Z, -side * 1.0);
    if (la) rotateWorld(la, Z, -side * 0.12);
  }
  scene.updateMatrixWorld(true);

  // ---- bone segments in posed space (for radial shaping) ----
  const segs: Record<string, [THREE.Vector3, THREE.Vector3]> = {};
  for (const [name, b] of Object.entries(bones)) {
    const a = b.getWorldPosition(V());
    const prefer = CHILD_PREF[base(name)];
    let child = b.children.find((c) => (c as THREE.Bone).isBone && prefer && c.name.startsWith(prefer));
    child ??= b.children.find((c) => (c as THREE.Bone).isBone);
    segs[name] = [a, child ? child.getWorldPosition(V()) : a.clone()];
  }

  // ---- body-type factors per bone ----
  const w0 = THREE.MathUtils.clamp(p.weight, 0, 1) - 0.5;
  const wd = w0 > 0 ? w0 * 1.8 : w0;
  const md = THREE.MathUtils.clamp(p.muscle, 0, 1) - 0.5;
  const age = THREE.MathUtils.clamp(p.age ?? 0.3, 0, 1) - 0.3;
  const RAD: Record<string, number> = {
    pelvis: 0.45 * wd + 0.05 * md,
    spine_01: 0.6 * wd + 0.0 * md + 0.12 * Math.max(0, age),
    spine_02: 0.4 * wd + 0.18 * md,
    spine_03: 0.2 * wd + 0.3 * md,
    clavicle: 0.2 * wd + 0.4 * md,
    neck_01: 0.25 * wd + 0.3 * md,
    upperarm: 0.55 * wd + 0.6 * md,
    lowerarm: 0.35 * wd + 0.4 * md,
    thigh: 0.55 * wd + 0.2 * md,
    calf: 0.35 * wd + 0.15 * md,
  };
  const BELLY: Record<string, number> = { pelvis: 0.25 * Math.max(0, wd), spine_01: 0.6 * Math.max(0, wd) + 0.15 * Math.max(0, age), spine_02: 0.3 * Math.max(0, wd) };
  const shoulderOut = 0.03 * md + 0.012 * wd; // metres, before height scaling

  // ---- bodysuit cut lines: neckline, cuffs and ankles as clean planes ----
  const wp = (n: string) => (bones[n] ? bones[n].getWorldPosition(V()) : null);
  const neckY = (wp("neck_01")?.y ?? 1.5) + 0.018;
  const footY = Math.max(wp("foot_l")?.y ?? 0.08, wp("foot_r")?.y ?? 0.08) + 0.015;
  const cuffs = ["l", "r"].map((sd) => {
    const h = wp(`hand_${sd}`), la = wp(`lowerarm_${sd}`);
    return h && la ? { at: h, dir: h.clone().sub(la).normalize() } : null;
  }).filter(Boolean) as { at: THREE.Vector3; dir: THREE.Vector3 }[];
  const isSkin = (c: THREE.Vector3, onArm: boolean) => c.y > neckY || c.y < footY || (onArm && cuffs.some((k) => c.distanceTo(k.at) < 0.3 && R.subVectors(c, k.at).dot(k.dir) > -0.012));

  // ---- bake every skinned mesh ----
  const pos: number[] = [];
  const parts: Part[] = [];
  const P = V(), C = V(), AB = V(), R = V(), D = V();
  let maxY = 0;
  const meshes: THREE.SkinnedMesh[] = [];
  scene.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(o as THREE.SkinnedMesh);
  });
  for (const mesh of meshes) {
    const g = mesh.geometry;
    const si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
    const boneNames = mesh.skeleton.bones.map((b) => b.name);
    const kind: Part | null = /brow/i.test(mesh.name) || mesh.parent?.name === "Eyebrows" ? "brow" : /eye/i.test(mesh.name) || mesh.parent?.name === "Eyes" ? "eye" : null;
    const vcount = g.attributes.position.count;
    const baked: THREE.Vector3[] = [];
    const posed: THREE.Vector3[] = [];
    const onArm: boolean[] = [];
    for (let i = 0; i < vcount; i++) {
      mesh.getVertexPosition(i, P);
      P.applyMatrix4(mesh.matrixWorld);
      D.set(0, 0, 0);
      let best = 0, bestName = "";
      for (let k = 0; k < 4; k++) {
        const w = sw.getComponent(i, k);
        if (w <= 0) continue;
        const name = boneNames[si.getComponent(i, k)];
        if (w > best) [best, bestName] = [w, name];
        const bn = base(name);
        const f = RAD[bn] ?? 0, belly = BELLY[bn] ?? 0;
        if (!f && !belly && !/^(clavicle|upperarm|lowerarm|hand|index|middle|pinky|ring|thumb)/.test(bn)) continue;
        // closest point on this bone's segment
        const [A, B] = segs[name];
        AB.subVectors(B, A);
        const t = AB.lengthSq() > 1e-9 ? THREE.MathUtils.clamp(R.subVectors(P, A).dot(AB) / AB.lengthSq(), 0, 1) : 0;
        C.copy(A).addScaledVector(AB, t);
        R.subVectors(P, C);
        D.addScaledVector(R, w * f);
        if (belly && R.z > 0) D.z += w * R.z * belly;
        // wider shoulders: slide the whole arm chain outwards
        if (/^(clavicle|upperarm|lowerarm|hand|index|middle|pinky|ring|thumb)/.test(bn)) D.x += w * Math.sign(A.x || P.x) * shoulderOut * (bn === "clavicle" ? 0.5 : 1);
      }
      if (kind) D.set(0, 0, 0);
      posed.push(P.clone());
      P.add(D);
      baked.push(P.clone());
      void best;
      onArm.push(/^(lowerarm|hand|index|middle|pinky|ring|thumb)/.test(base(bestName)));
      maxY = Math.max(maxY, P.y);
    }
    const idx = g.index;
    const tri = idx ? idx.count / 3 : vcount / 3;
    for (let t = 0; t < tri; t++) {
      const ids = [0, 1, 2].map((j) => (idx ? idx.getX(t * 3 + j) : t * 3 + j));
      for (const id of ids) pos.push(baked[id].x, baked[id].y, baked[id].z);
      // part from the triangle centre in posed space, against the cut planes
      const cen = posed[ids[0]].clone().add(posed[ids[1]]).add(posed[ids[2]]).divideScalar(3);
      const arm = ids.filter((id) => onArm[id]).length >= 2;
      parts.push(kind ?? (isSkin(cen, arm) ? "skin" : "suit"));
    }
  }

  // scale to the requested height (feet stay on the ground)
  const sc = p.height / maxY;
  for (let i = 0; i < pos.length; i++) pos[i] *= sc;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geometry.computeVertexNormals();
  return { geometry, parts };
}
