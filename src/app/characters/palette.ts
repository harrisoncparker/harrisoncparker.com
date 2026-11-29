import * as THREE from "three";

/**
 * Palette atlas: one texture with a vertical gradient column per "slot".
 * The model is unlit. Light comes from the gradient: each body region
 * (a whole leg, the torso, the head) samples its column from top (lit,
 * shifted warm) to bottom (shadow, shifted cool), like hand-painted
 * low-poly figures.
 */
export const SLOTS = ["skin", "hair", "primary", "secondary", "accent", "metal", "dark", "eye", "white", "warm", "prop", "leaf"] as const;
export type Slot = (typeof SLOTS)[number];

export const SLOT_COUNT = SLOTS.length;
const COL_W = 32;
const TEX_H = 256;

/** Slots the user/randomizer sets; "warm" is derived from skin. */
export type PaletteColors = Record<Exclude<Slot, "warm">, string>;

export interface GradientStyle {
  contrast: number; // 0..1 lightness spread
  hueShift: number; // 0..1 how far top/bottom drift in hue
}

const hslOf = (hex: string) => {
  const hsl = { h: 0, s: 0, l: 0 };
  new THREE.Color(hex).getHSL(hsl);
  return hsl;
};

/** Warmer, slightly deeper version of a skin tone (noses, lips). */
export function warmSkin(hex: string, deeper = 0): string {
  const c = new THREE.Color(hex);
  const hsl = hslOf(hex);
  const h = hsl.h > 0.5 ? hsl.h - 1 : hsl.h; // keep reds continuous
  c.setHSL((h * 0.8 + 1) % 1, Math.min(1, hsl.s * 1.12 + 0.04), Math.max(0.05, hsl.l * (0.93 - deeper)));
  return "#" + c.getHexString();
}

/** Move hue toward a target hue by amount (shortest way round). */
function toward(h: number, target: number, amt: number) {
  let d = target - h;
  if (d > 0.5) d -= 1;
  if (d < -0.5) d += 1;
  return (h + d * amt + 1) % 1;
}

/** Light end drifts to yellow, shadow end drifts to blue-violet. */
export function gradientStops(hex: string, g: GradientStyle) {
  const { h, s, l } = hslOf(hex);
  const spread = 0.05 + 0.22 * g.contrast;
  const shift = 0.05 + 0.4 * g.hueShift;
  const sat = s < 0.08 ? s : Math.min(1, s * (1 + 0.25 * g.hueShift));
  const top = new THREE.Color().setHSL(toward(h, 0.14, shift), sat, THREE.MathUtils.clamp(l + spread * 0.75, 0, 0.97));
  const bot = new THREE.Color().setHSL(toward(h, 0.72, shift * 0.9), Math.min(1, sat * 1.05), THREE.MathUtils.clamp(l - spread, 0.03, 1));
  return ["#" + top.getHexString(), hex, "#" + bot.getHexString()];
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

  update(colors: PaletteColors, g: GradientStyle) {
    const ctx = this.canvas.getContext("2d")!;
    SLOTS.forEach((slot, i) => {
      const base = slot === "warm" ? warmSkin(colors.skin) : colors[slot];
      const skinLike = slot === "skin" || slot === "warm";
      const [top, mid, bot] = gradientStops(base, skinLike ? { contrast: g.contrast * 0.8, hueShift: g.hueShift * 0.35 } : g);
      const grad = ctx.createLinearGradient(0, 0, 0, TEX_H);
      // canvas y=0 is texture v=1 (lit)
      grad.addColorStop(0, top);
      grad.addColorStop(0.5, mid);
      grad.addColorStop(1, bot);
      ctx.fillStyle = grad;
      ctx.fillRect(i * COL_W, 0, COL_W, TEX_H);
    });
    this.map.needsUpdate = true;
  }

  dataURL() {
    return this.canvas.toDataURL();
  }

  dispose() {
    this.map.dispose();
  }
}

// Fake light direction used only for the small per-facet term.
const LIGHT = new THREE.Vector3(-0.35, 1, 0.55).normalize();

/**
 * Bake fake light into UVs. v is mostly the vertex's height inside its
 * region (smooth gradient across the whole leg / torso / head) plus a
 * small per-facet term so the low-poly planes still read.
 */
export function paintGeometry(geo: THREE.BufferGeometry, slot: Slot, range: [number, number], opts: { flat?: boolean; facet?: number } = {}) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g.attributes.normal) g.deleteAttribute("normal");
  const pos = g.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  const u = (SLOTS.indexOf(slot) + 0.5) / SLOT_COUNT;
  const [y0, y1] = range;
  const h = Math.max(1e-6, y1 - y0);
  const facetAmt = opts.facet ?? 0.16;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), ab = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    c.fromBufferAttribute(pos, i + 2);
    n.subVectors(c, b).cross(ab.subVectors(a, b)).normalize();
    const facing = n.dot(LIGHT); // -1..1, constant per face
    for (let j = 0; j < 3; j++) {
      const t = THREE.MathUtils.clamp((pos.getY(i + j) - y0) / h, 0, 1);
      let v = opts.flat ? 0.5 : 0.06 + 0.88 * t + facetAmt * facing * 0.5;
      v = THREE.MathUtils.clamp(v, 0.02, 0.98);
      uv[(i + j) * 2] = u;
      uv[(i + j) * 2 + 1] = v;
    }
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}
