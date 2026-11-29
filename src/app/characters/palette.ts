import * as THREE from "three";

/**
 * Palette atlas: one texture with a vertical gradient column per "slot".
 * Every mesh maps its UVs into one column, so the whole character uses
 * one material + one texture (classic low-poly gradient swatch workflow).
 */
export const SLOTS = [
  "skin",
  "hair",
  "primary",
  "secondary",
  "accent",
  "metal",
  "dark",
  "eye",
  "white",
  "warm",
] as const;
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

function shade(hex: string, amt: number): string {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(hsl.h, Math.min(1, hsl.s * (1 + amt * 0.15)), THREE.MathUtils.clamp(hsl.l + amt, 0, 1));
  return "#" + c.getHexString();
}

export class PaletteTexture {
  canvas: HTMLCanvasElement;
  emissiveCanvas: HTMLCanvasElement;
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;

  constructor() {
    this.canvas = document.createElement("canvas");
    this.canvas.width = COL_W * SLOT_COUNT;
    this.canvas.height = TEX_H;
    this.emissiveCanvas = document.createElement("canvas");
    this.emissiveCanvas.width = COL_W * SLOT_COUNT;
    this.emissiveCanvas.height = TEX_H;
    this.map = this.makeTex(this.canvas);
    this.map.colorSpace = THREE.SRGBColorSpace;
    this.emissiveMap = this.makeTex(this.emissiveCanvas);
    this.emissiveMap.colorSpace = THREE.SRGBColorSpace;
  }

  private makeTex(c: HTMLCanvasElement) {
    const t = new THREE.CanvasTexture(c);
    t.generateMipmaps = false;
    t.minFilter = THREE.LinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  }

  update(colors: PaletteColors) {
    const ctx = this.canvas.getContext("2d")!;
    const ectx = this.emissiveCanvas.getContext("2d")!;
    ectx.fillStyle = "#000";
    ectx.fillRect(0, 0, this.emissiveCanvas.width, TEX_H);
    SLOTS.forEach((slot, i) => {
      const base = slot === "warm" ? warmSkin(colors.skin) : colors[slot];
      const g = ctx.createLinearGradient(0, 0, 0, TEX_H);
      // canvas y=0 is texture v=1 (top of part) -> lighter at top
      g.addColorStop(0, shade(base, 0.1));
      g.addColorStop(0.5, base);
      g.addColorStop(1, shade(base, -0.09));
      ctx.fillStyle = g;
      ctx.fillRect(i * COL_W, 0, COL_W, TEX_H);
      if (slot === "accent") {
        ectx.fillStyle = base;
        ectx.fillRect(i * COL_W, 0, COL_W, TEX_H);
      }
    });
    this.map.needsUpdate = true;
    this.emissiveMap.needsUpdate = true;
  }

  dataURL() {
    return this.canvas.toDataURL();
  }
}

/** Map a geometry's UVs into a slot column; v follows height in the part. */
export function paintGeometry(geo: THREE.BufferGeometry, slot: Slot, vRange: [number, number] = [0.08, 0.92]) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  const pos = g.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  const u = (SLOTS.indexOf(slot) + 0.5) / SLOT_COUNT;
  const h = Math.max(1e-6, bb.max.y - bb.min.y);
  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getY(i) - bb.min.y) / h;
    uv[i * 2] = u;
    uv[i * 2 + 1] = vRange[0] + t * (vRange[1] - vRange[0]);
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}
