import * as THREE from "three";

export const EYE_STYLES = ["round", "almond", "hooded", "wide", "happy", "sleepy"] as const;
export const BROW_STYLES = ["thin", "straight", "arched", "thick"] as const;
export const MOUTH_STYLES = ["neutral", "smile", "grin", "full", "smirk", "frown", "o"] as const;
export type EyeStyle = (typeof EYE_STYLES)[number];
export type BrowStyle = (typeof BROW_STYLES)[number];
export type MouthStyle = (typeof MOUTH_STYLES)[number];

/** Images are shared by every character; load once. */
const imgs: Record<string, HTMLImageElement> = {};
let loading: Promise<void> | null = null;

export function loadFaceImages(base: string) {
  if (loading) return loading;
  const names = [
    "iris",
    ...EYE_STYLES.flatMap((s) => [`eye-${s}-sclera`, `eye-${s}-lash`]),
    ...BROW_STYLES.map((s) => `brow-${s}`),
    ...MOUTH_STYLES.map((s) => `mouth-${s}`),
  ];
  loading = Promise.all(
    names.map(
      (n) =>
        new Promise<void>((res, rej) => {
          const im = new Image();
          im.onload = () => {
            imgs[n] = im;
            res();
          };
          im.onerror = () => rej(new Error("missing " + n));
          im.src = base + n + ".png";
        })
    )
  ).then(() => undefined);
  return loading;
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

function decal() {
  const c = document.createElement("canvas");
  c.width = c.height = 4;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    alphaTest: 0.45,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  return { c, tex, mat };
}

/**
 * One character's face textures: PNGs composited and tinted
 * (iris -> eye colour, brows -> hair colour, mouth -> lip colour).
 */
export class FaceSet {
  eye = decal();
  brow = decal();
  mouth = decal();

  get materials() {
    return { eye: this.eye.mat, brow: this.brow.mat, mouth: this.mouth.mat };
  }

  update(o: { eye: EyeStyle; brow: BrowStyle; mouth: MouthStyle; eyeColor: string; hairColor: string; lipColor: string }) {
    const sclera = imgs[`eye-${o.eye}-sclera`];
    const e = this.eye.c;
    e.width = sclera.width;
    e.height = sclera.height;
    const ex = e.getContext("2d")!;
    ex.drawImage(sclera, 0, 0);
    ex.globalCompositeOperation = "source-atop";
    ex.drawImage(tinted(imgs.iris, o.eyeColor), 0, 0);
    ex.globalCompositeOperation = "source-over";
    ex.drawImage(imgs[`eye-${o.eye}-lash`], 0, 0);
    this.eye.tex.dispose();
    this.eye.tex.needsUpdate = true;
    this.blit(this.brow, tinted(imgs[`brow-${o.brow}`], o.hairColor));
    this.blit(this.mouth, tinted(imgs[`mouth-${o.mouth}`], o.lipColor));
  }

  private blit(d: ReturnType<typeof decal>, src: HTMLCanvasElement) {
    d.c.width = src.width;
    d.c.height = src.height;
    d.c.getContext("2d")!.drawImage(src, 0, 0);
    d.tex.dispose();
    d.tex.needsUpdate = true;
  }

  dispose() {
    for (const d of [this.eye, this.brow, this.mouth]) {
      d.tex.dispose();
      d.mat.dispose();
    }
  }
}
