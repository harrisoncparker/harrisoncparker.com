import * as THREE from "three";

/**
 * Palette atlas: one texture with a vertical gradient column per "slot".
 * The model is unlit: all light and shadow comes from where each face
 * samples its column (top = lit, bottom = shadow). Contrast is kept low.
 */
export const SLOTS = ["skin", "hair", "primary", "secondary", "accent", "metal", "dark", "eye", "white", "warm"] as const;
export type Slot = (typeof SLOTS)[number];

export const SLOT_COUNT = SLOTS.length;
const COL_W = 32;
const TEX_H = 256;

/** Slots the user/randomizer sets; "warm" is derived from skin. */
export type PaletteColors = Record<Exclude<Slot, "warm">, string>;

/** Warmer, slightly deeper version of a skin tone (noses, lips). */
export function warmSkin(hex: string, deeper = 0): string {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  const h = hsl.h > 0.5 ? hsl.h - 1 : hsl.h; // keep reds continuous
  c.setHSL((h * 0.8 + 1) % 1, Math.min(1, hsl.s * 1.12 + 0.04), Math.max(0.05, hsl.l * (0.93 - deeper)));
  return "#" + c.getHexString();
}

/** Shift lightness; shadows drift slightly cool, lights slightly warm. */
function shade(hex: string, amt: number): string {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  const target = amt > 0 ? 0.11 : 0.68; // warm orange vs cool violet
  let dh = target - hsl.h;
  if (dh > 0.5) dh -= 1;
  if (dh < -0.5) dh += 1;
  const hue = (hsl.h + dh * Math.abs(amt) * 0.35 + 1) % 1;
  c.setHSL(hue, THREE.MathUtils.clamp(hsl.s * (1 + Math.abs(amt) * 0.4), 0, 1), THREE.MathUtils.clamp(hsl.l + amt, 0, 1));
  return "#" + c.getHexString();
}

export class PaletteTexture {
  canvas: HTMLCanvasElement;
  map: THREE.CanvasTexture;

  constructor() {
    this.canvas = document.createElement("canvas");
    this.canvas.width = COL_W * SLOT_COUNT;
    this.canvas.height = TEX_H;
    const t = new THREE.CanvasTexture(this.canvas);
    t.generateMipmaps = false;
    t.minFilter = THREE.LinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    this.map = t;
  }

  update(colors: PaletteColors) {
    const ctx = this.canvas.getContext("2d")!;
    SLOTS.forEach((slot, i) => {
      const base = slot === "warm" ? warmSkin(colors.skin) : colors[slot];
      const g = ctx.createLinearGradient(0, 0, 0, TEX_H);
      // canvas y=0 is texture v=1 (lit) -> canvas bottom is shadow
      g.addColorStop(0, shade(base, 0.06));
      g.addColorStop(0.45, base);
      g.addColorStop(1, shade(base, -0.11));
      ctx.fillStyle = g;
      ctx.fillRect(i * COL_W, 0, COL_W, TEX_H);
    });
    this.map.needsUpdate = true;
  }

  dataURL() {
    return this.canvas.toDataURL();
  }
}

// Fake light: mostly from above, a little from the front-left.
const LIGHT = new THREE.Vector3(-0.35, 1, 0.55).normalize();

/**
 * Bake fake lighting into UVs. Each triangle samples its slot column at
 * a height made of (a) where it sits in the part (top = lit) and
 * (b) which way it faces (up/towards light = lit, down = shadow).
 * Geometry must already be in its final (character) space.
 */
export function paintGeometry(geo: THREE.BufferGeometry, slot: Slot, opts: { flat?: boolean; bias?: number } = {}) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g.attributes.normal) g.deleteAttribute("normal");
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  const pos = g.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  const u = (SLOTS.indexOf(slot) + 0.5) / SLOT_COUNT;
  const h = Math.max(1e-6, bb.max.y - bb.min.y);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), ab = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    c.fromBufferAttribute(pos, i + 2);
    n.subVectors(c, b).cross(ab.subVectors(a, b)).normalize();
    const facing = n.dot(LIGHT) * 0.5 + 0.5; // 0 = away, 1 = towards light
    // one value per triangle -> true flat-shaded facets
    const t = ((a.y + b.y + c.y) / 3 - bb.min.y) / h;
    let v = opts.flat ? 0.55 : 0.3 * t + 0.7 * facing;
    v = THREE.MathUtils.clamp(v + (opts.bias ?? 0), 0.03, 0.97);
    for (let j = 0; j < 3; j++) {
      uv[(i + j) * 2] = u;
      uv[(i + j) * 2 + 1] = v;
    }
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}
