import * as THREE from "three";

export const EYE_STYLES = ["round", "almond", "hooded", "wide"] as const;
export const BROW_STYLES = ["thin", "straight", "arched", "thick"] as const;
export const MOUTH_STYLES = ["neutral", "smile", "full", "smirk"] as const;
export type EyeStyle = (typeof EYE_STYLES)[number];
export type BrowStyle = (typeof BROW_STYLES)[number];
export type MouthStyle = (typeof MOUTH_STYLES)[number];

const BASE = "/characters/face/";

function load(src: string) {
  return new Promise<HTMLImageElement>((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = rej;
    im.src = BASE + src;
  });
}

/** Draw an image multiplied by a colour, keeping its alpha. */
function tinted(img: HTMLImageElement, color: string) {
  const c = document.createElement("canvas");
  c.width = img.width;
  c.height = img.height;
  const x = c.getContext("2d")!;
  x.drawImage(img, 0, 0);
  x.globalCompositeOperation = "multiply";
  x.fillStyle = color;
  x.fillRect(0, 0, c.width, c.height);
  x.globalCompositeOperation = "destination-in";
  x.drawImage(img, 0, 0);
  return c;
}

function decalMaterial() {
  const c = document.createElement("canvas");
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    alphaTest: 0.45,
    roughness: 0.6,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  return { c, tex, mat };
}

/**
 * Loads the face PNGs once, then composites tinted versions
 * (iris -> eye colour, brows -> hair colour, mouth -> lip colour)
 * into one canvas texture per feature.
 */
export class FaceTextures {
  private imgs: Record<string, HTMLImageElement> = {};
  eye = decalMaterial();
  brow = decalMaterial();
  mouth = decalMaterial();

  async load() {
    const names = [
      "iris",
      ...EYE_STYLES.flatMap((s) => [`eye-${s}-sclera`, `eye-${s}-lash`]),
      ...BROW_STYLES.map((s) => `brow-${s}`),
      ...MOUTH_STYLES.map((s) => `mouth-${s}`),
    ];
    const ims = await Promise.all(names.map((n) => load(n + ".png")));
    names.forEach((n, i) => (this.imgs[n] = ims[i]));
  }

  get materials() {
    return { eye: this.eye.mat, brow: this.brow.mat, mouth: this.mouth.mat };
  }

  update(o: { eye: EyeStyle; brow: BrowStyle; mouth: MouthStyle; eyeColor: string; hairColor: string; lipColor: string }) {
    // eye: sclera -> iris clipped to sclera -> lashes + highlight
    const sclera = this.imgs[`eye-${o.eye}-sclera`];
    const e = this.eye.c;
    e.width = sclera.width;
    e.height = sclera.height;
    const ex = e.getContext("2d")!;
    ex.drawImage(sclera, 0, 0);
    ex.globalCompositeOperation = "source-atop";
    ex.drawImage(tinted(this.imgs.iris, o.eyeColor), 0, 0);
    ex.globalCompositeOperation = "source-over";
    ex.drawImage(this.imgs[`eye-${o.eye}-lash`], 0, 0);
    this.eye.tex.needsUpdate = true;

    const b = tinted(this.imgs[`brow-${o.brow}`], o.hairColor);
    this.blit(this.brow, b);
    const m = tinted(this.imgs[`mouth-${o.mouth}`], o.lipColor);
    this.blit(this.mouth, m);
  }

  private blit(d: ReturnType<typeof decalMaterial>, src: HTMLCanvasElement) {
    d.c.width = src.width;
    d.c.height = src.height;
    d.c.getContext("2d")!.drawImage(src, 0, 0);
    d.tex.needsUpdate = true;
  }
}
