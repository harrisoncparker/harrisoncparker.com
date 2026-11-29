"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { PaletteTexture, PaletteColors, GradientStyle, warmSkin } from "./palette";
import { FaceSet, loadFaceImages, EYE_STYLES, BROW_STYLES, MOUTH_STYLES } from "./face";
import {
  ACCESSORIES, BEARDS, BOTTOMS, buildCharacter, CharacterParams, HAIR_STYLES, NOSE_STYLES, POSES, POSE_FOR_PROP, PROPS, SHOES, TOPS, Accessory, Prop,
} from "./builder";

const SKIN_TONES = ["#f6d7c3", "#eac0a0", "#d9a582", "#c68863", "#b0744f", "#95603f", "#7a4a2f", "#5e3822", "#462817", "#33200f"];
const FANTASY_SKIN = ["#6fd17a", "#8fe06b", "#b07ae0", "#7d8cf0", "#ff8a7a", "#f2a65a", "#5ec8c8", "#e070b8"];
const HAIR_COLORS = ["#16110d", "#3b2417", "#6b4228", "#a66b3a", "#d9b26f", "#e8e0cf", "#8e8e8e", "#d8452f", "#3a7bd5", "#9b4dca", "#ff5fa2", "#38d39f"];
const CLOTH_COLORS = ["#2f6fbf", "#e4572e", "#2a9d8f", "#f2c14e", "#3d405b", "#f4f1de", "#7b4fb0", "#81b29a", "#1d1e2c", "#e0457b", "#ff9f1c", "#5b7065", "#2ec4b6", "#a63d40", "#90be6d", "#4361ee"];
const ACCENT_COLORS = ["#3ef2ff", "#ff3df2", "#7dff4a", "#ffb02e", "#ff3b3b", "#ffffff"];
const EYE_COLORS = ["#2b1a10", "#4a2e1a", "#2f5f8f", "#4f7a3a", "#7a7a7a", "#111111", "#c43bd6", "#e0a020"];
const PROP_COLORS = ["#8a5a3b", "#c9a46a", "#3d405b", "#e4572e", "#f2c14e", "#2a9d8f", "#b5838d"];
const LEAF_COLORS = ["#5fbf4f", "#3f9a5a", "#9ccc45", "#2e8b57"];
const BACKGROUNDS = ["#4e9a9f", "#7a8a6a", "#b98b82", "#5c6b9c", "#d8c9a8", "#2b2f45"];

type State = CharacterParams & { colors: PaletteColors };
type SceneStyle = "stripes" | "ground" | "plain";
interface Look extends GradientStyle { pixel: number; dither: number; levels: number; bg: string; scene: SceneStyle }
const DEFAULT_LOOK: Look = { pixel: 3, dither: 0.7, levels: 20, contrast: 0.5, hueShift: 0.42, bg: "#4e9a9f", scene: "stripes" };

function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomState(seed: number): State {
  const r = mulberry32(seed);
  const pick = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)];
  const frame = r() < 0.5 ? r() * 0.3 : 0.7 + r() * 0.3;
  const age = r() < 0.18 ? r() * 0.4 : 0.75 + r() * 0.25;
  const primary = pick(CLOTH_COLORS);
  let secondary = pick(CLOTH_COLORS);
  while (secondary === primary) secondary = pick(CLOTH_COLORS);
  const prop: Prop = r() < 0.45 ? "none" : pick(PROPS.slice(1));
  const pose = POSE_FOR_PROP[prop] ?? pick(["idle", "idle", "hands-on-hips", "wave", "shy", "walk", "lean-back", "crouch"] as const);
  const accessories = ACCESSORIES.filter((a) => r() < (a === "glasses" ? 0.25 : a === "backpack" ? 0.2 : 0.12));
  return {
    frame, age,
    weight: Math.pow(r(), 1.4),
    muscle: r(),
    height: r(),
    headSize: 0.25 + r() * 0.7,
    legs: 0.2 + r() * 0.7,
    jaw: r(), nose: r(), lips: r(), eyes: r(), brow: r(),
    eyeStyle: pick(EYE_STYLES),
    browStyle: pick(BROW_STYLES),
    mouthStyle: pick(MOUTH_STYLES),
    noseStyle: pick(NOSE_STYLES),
    hair: pick(HAIR_STYLES),
    beard: frame < 0.4 && age > 0.6 && r() < 0.45 ? pick(BEARDS.slice(1)) : "none",
    top: pick(TOPS),
    bottom: frame > 0.6 && r() < 0.35 ? "skirt" : pick(BOTTOMS),
    shoes: pick(SHOES),
    accessories: accessories.includes("jetpack") ? accessories.filter((a) => a !== "backpack") : accessories,
    pose, prop,
    colors: {
      skin: r() < 0.22 ? pick(FANTASY_SKIN) : pick(SKIN_TONES),
      hair: pick(HAIR_COLORS),
      primary, secondary,
      accent: pick(ACCENT_COLORS),
      metal: pick(["#9aa3ad", "#6c7580", "#c9b98f", "#4a4f57"]),
      dark: pick(["#22252b", "#2e2a26", "#1b2233"]),
      eye: pick(EYE_COLORS),
      white: "#ece6dc",
      prop: pick(PROP_COLORS),
      leaf: pick(LEAF_COLORS),
    },
  };
}

// ------------------------------------------------------------------ render helpers

const POST_FRAG = `
varying vec2 vUv;
uniform sampler2D tDiffuse;
uniform vec2 uRes;
uniform float uLevels;
uniform float uDither;
float b2(vec2 a){ a = floor(a); return fract(a.x * 0.5 + a.y * a.y * 0.75); }
float bayer4(vec2 a){ return b2(0.5 * a) * 0.25 + b2(a); }
vec3 toSRGB(vec3 c){ return mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c)); }
void main(){
  vec2 px = floor(vUv * uRes);
  vec3 c = toSRGB(texture2D(tDiffuse, (px + 0.5) / uRes).rgb);
  float L = uLevels - 1.0;
  float d = (bayer4(px) - 0.5) * uDither;
  c = floor(c * L + 0.5 + d) / L;
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

function stripesCanvas(w: number, h: number, bg: string, scene: SceneStyle) {
  const c = document.createElement("canvas");
  c.width = Math.max(2, w);
  c.height = Math.max(2, h);
  const x = c.getContext("2d")!;
  const base = new THREE.Color(bg);
  if (scene === "ground") {
    const g = x.createLinearGradient(0, 0, 0, c.height);
    g.addColorStop(0, "#" + base.clone().offsetHSL(0, -0.05, 0.12).getHexString());
    g.addColorStop(1, "#" + base.clone().offsetHSL(0, 0, 0.02).getHexString());
    x.fillStyle = g;
    x.fillRect(0, 0, c.width, c.height);
    return c;
  }
  x.fillStyle = bg;
  x.fillRect(0, 0, c.width, c.height);
  if (scene === "stripes") {
    x.strokeStyle = "#" + base.clone().offsetHSL(0, 0, 0.035).getHexString();
    const sw = Math.max(3, Math.round(c.width / 60));
    x.lineWidth = sw;
    for (let i = -c.height; i < c.width + c.height; i += sw * 2.6) {
      x.beginPath();
      x.moveTo(i, c.height);
      x.lineTo(i + c.height, 0);
      x.stroke();
    }
  }
  return c;
}

interface Built { group: THREE.Group; palette: PaletteTexture; face: FaceSet; mat: THREE.MeshBasicMaterial; shadow: THREE.Mesh }

function makeCharacter(s: State, look: Look, shadowMat: THREE.Material): Built {
  const palette = new PaletteTexture();
  palette.update(s.colors, look);
  const face = new FaceSet();
  const lum = new THREE.Color(s.colors.skin).getHSL({ h: 0, s: 0, l: 0 }).l;
  face.update({ eye: s.eyeStyle, brow: s.browStyle, mouth: s.mouthStyle, eyeColor: s.colors.eye, hairColor: s.colors.hair, lipColor: warmSkin(s.colors.skin, lum < 0.3 ? -0.25 : 0.14) });
  const mat = new THREE.MeshBasicMaterial({ map: palette.map, side: THREE.DoubleSide });
  const group = buildCharacter(s, { body: mat, ...face.materials });
  const body = group.getObjectByName("body") as THREE.Mesh;
  const shadow = new THREE.Mesh(body.geometry, shadowMat);
  shadow.matrixAutoUpdate = false;
  return { group, palette, face, mat, shadow };
}

function disposeCharacter(b: Built, scene: THREE.Scene) {
  scene.remove(b.group);
  scene.remove(b.shadow);
  b.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
  b.palette.dispose();
  b.face.dispose();
  b.mat.dispose();
}

// light rays fall down, to the right and back
const SHADOW_PROJ = new THREE.Matrix4().set(1, 0.55, 0, 0, 0, 0, 0, 0.002, 0, -0.3, 1, 0, 0, 0, 0, 1);

export default function Generator({ assetBase = "/characters/face/" }: { assetBase?: string }) {
  const mountRef = useRef<HTMLDivElement>(null);
  const ctx = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    rt: THREE.WebGLRenderTarget;
    post: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
    postScene: THREE.Scene;
    postCam: THREE.OrthographicCamera;
    ground: THREE.Mesh;
    shadowMat: THREE.MeshBasicMaterial;
    chars: Built[];
    look: Look;
    applyLook: () => void;
  } | null>(null);
  const [seed, setSeed] = useState(1337);
  const [state, setState] = useState<State>(() => randomState(1337));
  const [look, setLook] = useState<Look>(DEFAULT_LOOK);
  const [lineup, setLineup] = useState(false);
  const [lineupSeed, setLineupSeed] = useState(7);
  const [spin, setSpin] = useState(false);
  const [swatch, setSwatch] = useState("");
  const [ready, setReady] = useState(false);
  const [panelOpen, setPanelOpen] = useState(true);

  // ---- three setup ----
  useEffect(() => {
    const el = mountRef.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.NoToneMapping;
    el.appendChild(renderer.domElement);
    renderer.domElement.style.imageRendering = "pixelated";

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 60);
    camera.position.set(1.4, 1.35, 3.9);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.88, 0);
    controls.enableDamping = true;
    controls.minDistance = 0.8;
    controls.maxDistance = 12;
    controls.maxPolarAngle = Math.PI * 0.56;
    controls.autoRotateSpeed = 1.2;

    const ground = new THREE.Mesh(new THREE.CircleGeometry(30, 24), new THREE.MeshBasicMaterial({ color: "#000" }));
    ground.rotation.x = -Math.PI / 2;
    scene.add(ground);
    const shadowMat = new THREE.MeshBasicMaterial({ color: "#000", polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });

    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    const post = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        uniforms: { tDiffuse: { value: rt.texture }, uRes: { value: new THREE.Vector2(4, 4) }, uLevels: { value: 14 }, uDither: { value: 1 } },
        vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
        fragmentShader: POST_FRAG,
        depthTest: false,
      })
    );
    const postScene = new THREE.Scene();
    postScene.add(post);
    const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    const c = { renderer, scene, camera, controls, rt, post, postScene, postCam, ground, shadowMat, chars: [] as Built[], look: DEFAULT_LOOK, applyLook: () => {} };
    c.applyLook = () => {
      const lk = c.look;
      const w = el.clientWidth, h = el.clientHeight;
      const px = Math.max(1, lk.pixel);
      const rw = Math.max(2, Math.floor(w / px)), rh = Math.max(2, Math.floor(h / px));
      rt.setSize(rw, rh);
      post.material.uniforms.uRes.value.set(rw, rh);
      post.material.uniforms.uLevels.value = lk.levels;
      post.material.uniforms.uDither.value = lk.dither;
      const old = scene.background as THREE.Texture | null;
      const bgTex = new THREE.CanvasTexture(stripesCanvas(rw, rh, lk.bg, lk.scene));
      bgTex.colorSpace = THREE.SRGBColorSpace;
      bgTex.magFilter = bgTex.minFilter = THREE.NearestFilter;
      scene.background = bgTex;
      old?.dispose?.();
      const base = new THREE.Color(lk.bg);
      const groundCol = lk.scene === "ground" ? base.clone().offsetHSL(0.02, 0.02, -0.08) : base.clone();
      (ground.material as THREE.MeshBasicMaterial).color.copy(groundCol);
      ground.visible = lk.scene === "ground";
      shadowMat.color.copy(groundCol.clone().lerp(new THREE.Color("#1a1030"), 0.32));
      scene.fog = lk.scene === "ground" ? new THREE.Fog(base.clone().offsetHSL(0, -0.05, 0.08), 6, 22) : null;
    };
    ctx.current = c;
    loadFaceImages(assetBase).then(() => setReady(true)).catch((e) => console.error("face PNGs failed to load", e));

    const resize = () => {
      const { clientWidth: w, clientHeight: h } = el;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      c.applyLook();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);

    let raf = 0;
    const tick = () => {
      controls.update();
      for (const b of c.chars) {
        b.group.updateMatrixWorld();
        b.shadow.matrix.multiplyMatrices(SHADOW_PROJ, b.group.matrixWorld);
      }
      if (c.look.pixel > 1 || c.look.dither > 0) {
        renderer.setRenderTarget(rt);
        renderer.render(scene, camera);
        renderer.setRenderTarget(null);
        renderer.render(postScene, postCam);
      } else {
        renderer.render(scene, camera);
      }
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      c.chars.forEach((b) => disposeCharacter(b, scene));
      rt.dispose();
      renderer.dispose();
      el.removeChild(renderer.domElement);
      ctx.current = null;
    };
  }, [assetBase]);

  // ---- look (no geometry rebuild) ----
  useEffect(() => {
    const c = ctx.current;
    if (!c) return;
    c.look = look;
    c.applyLook();
  }, [look]);

  // ---- rebuild characters ----
  useEffect(() => {
    const c = ctx.current;
    if (!c || !ready) return;
    c.chars.forEach((b) => disposeCharacter(b, c.scene));
    const states = lineup ? [0, 1, 2, 3, 4].map((i) => (i === 2 ? state : randomState(lineupSeed * 100 + i))) : [state];
    c.chars = states.map((s, i) => {
      const b = makeCharacter(s, look, c.shadowMat);
      if (lineup) {
        b.group.position.x = (i - 2) * 0.78;
        b.group.rotation.y = (i - 2) * -0.06;
      }
      c.scene.add(b.group, b.shadow);
      return b;
    });
    setSwatch(c.chars[lineup ? 2 : 0].palette.dataURL());
    // look.contrast / hueShift feed the palette; others don't need a rebuild
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, ready, lineup, lineupSeed, look.contrast, look.hueShift]);

  useEffect(() => {
    const c = ctx.current;
    if (!c) return;
    if (lineup) {
      c.controls.target.set(0, 0.8, 0);
      c.camera.position.set(0.4, 1.25, 6.4);
    } else {
      c.controls.target.set(0, 0.88, 0);
      c.camera.position.set(1.4, 1.35, 3.9);
    }
  }, [lineup]);

  useEffect(() => {
    if (ctx.current) ctx.current.controls.autoRotate = spin;
  }, [spin]);

  const set = <K extends keyof State>(key: K, v: State[K]) => setState((s) => ({ ...s, [key]: v }));
  const setColor = (slot: keyof PaletteColors, v: string) => setState((s) => ({ ...s, colors: { ...s.colors, [slot]: v } }));
  const setL = <K extends keyof Look>(key: K, v: Look[K]) => setLook((l) => ({ ...l, [key]: v }));
  const toggleAcc = (a: Accessory) => setState((s) => ({ ...s, accessories: s.accessories.includes(a) ? s.accessories.filter((x) => x !== a) : [...s.accessories, a] }));
  const setProp = (pr: Prop) => setState((s) => ({ ...s, prop: pr, pose: POSE_FOR_PROP[pr] ?? s.pose }));

  const randomize = useCallback((keepColors = false) => {
    const n = Math.floor(Math.random() * 1e9);
    setSeed(n);
    setLineupSeed(Math.floor(Math.random() * 1e6));
    setState((s) => {
      const r = randomState(n);
      return keepColors ? { ...r, colors: { ...r.colors, primary: s.colors.primary, secondary: s.colors.secondary } } : r;
    });
  }, []);

  const focus = (part: "head" | "body") => {
    const c = ctx.current;
    if (!c) return;
    const head = part === "head";
    const g = c.chars[lineup ? 2 : 0]?.group;
    const y = head && g ? (g.userData.headY as number) : 0.85;
    const dir = c.camera.position.clone().sub(c.controls.target).setY(0).normalize();
    c.controls.target.set(0, y, 0);
    c.camera.position.set(dir.x * (head ? 1.1 : 3.9), y + (head ? 0.05 : 0.5), dir.z * (head ? 1.1 : 3.9));
  };

  const download = (blob: Blob, name: string) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const exportGLB = () => {
    const g = ctx.current?.chars[lineup ? 2 : 0]?.group;
    if (!g) return;
    new GLTFExporter().parse(g, (res) => download(new Blob([res as ArrayBuffer], { type: "model/gltf-binary" }), `character-${seed}.glb`), (err) => console.error(err), { binary: true });
  };
  const exportPNG = () => ctx.current?.renderer.domElement.toBlob((b) => b && download(b, `character-${seed}.png`));

  return (
    <div className="fixed inset-0 flex flex-col md:flex-row bg-[#16182a] text-slate-100 font-[family-name:var(--font-chivo-mono)] text-sm">
      <div ref={mountRef} className="relative flex-1 min-h-[55dvh] overflow-hidden">
        <div className="absolute top-3 left-3 right-3 flex flex-wrap gap-2 pointer-events-none">
          <h1 className="text-base md:text-lg tracking-wide pointer-events-auto mr-auto drop-shadow">Low-poly character generator</h1>
          <button onClick={() => setPanelOpen((o) => !o)} className="md:hidden pointer-events-auto btn">{panelOpen ? "Hide panel" : "Show panel"}</button>
        </div>
        <div className="absolute bottom-3 left-3 right-3 flex flex-wrap gap-2">
          <button className="btn btn-accent" onClick={() => randomize()}>⟳ Randomize</button>
          <button className="btn" onClick={() => randomize(true)}>⟳ Keep colours</button>
          <button className={`btn ${lineup ? "btn-on" : ""}`} onClick={() => setLineup((v) => !v)}>{lineup ? "Single" : "Line-up"}</button>
          <button className="btn" onClick={() => focus("head")}>Face</button>
          <button className="btn" onClick={() => focus("body")}>Body</button>
          <button className="btn" onClick={() => setSpin((v) => !v)}>{spin ? "❚❚ Spin" : "▶ Spin"}</button>
        </div>
      </div>

      {panelOpen && (
        <aside className="md:w-80 max-h-[45dvh] md:max-h-none overflow-y-auto bg-[#1f2236] border-t md:border-t-0 md:border-l border-white/10 p-4 space-y-5">
          {lineup && <p className="text-xs text-slate-400">Line-up: the middle character is the one you edit. Randomize rolls the rest.</p>}
          <Section title="Pose & prop">
            <Chips options={POSES} value={state.pose} onChange={(v) => set("pose", v)} />
            <Label>Prop (sets a matching pose)</Label>
            <Chips options={PROPS} value={state.prop} onChange={setProp} />
          </Section>

          <Section title="Clothing colours">
            <ColorRow label="Primary" value={state.colors.primary} presets={CLOTH_COLORS} onChange={(v) => setColor("primary", v)} />
            <ColorRow label="Secondary" value={state.colors.secondary} presets={CLOTH_COLORS} onChange={(v) => setColor("secondary", v)} />
            <ColorRow label="Accent" value={state.colors.accent} presets={ACCENT_COLORS} onChange={(v) => setColor("accent", v)} />
            <ColorRow label="Prop" value={state.colors.prop} presets={PROP_COLORS} onChange={(v) => setColor("prop", v)} />
          </Section>

          <Section title="Figure">
            <Slider label="Frame" left="masc" right="fem" value={state.frame} onChange={(v) => set("frame", v)} />
            <Slider label="Age" left="child" right="adult" value={state.age} onChange={(v) => set("age", v)} />
            <Slider label="Head size" value={state.headSize} onChange={(v) => set("headSize", v)} />
            <Slider label="Legs" left="short" right="long" value={state.legs} onChange={(v) => set("legs", v)} />
            <Slider label="Weight" left="slim" right="heavy" value={state.weight} onChange={(v) => set("weight", v)} />
            <Slider label="Muscle" value={state.muscle} onChange={(v) => set("muscle", v)} />
            <Slider label="Height" left="short" right="tall" value={state.height} onChange={(v) => set("height", v)} />
          </Section>

          <Section title="Skin & face">
            <ColorRow label="Skin" value={state.colors.skin} presets={SKIN_TONES} onChange={(v) => setColor("skin", v)} />
            <ColorRow label="Fantasy skin" value={state.colors.skin} presets={FANTASY_SKIN} onChange={(v) => setColor("skin", v)} />
            <ColorRow label="Eyes" value={state.colors.eye} presets={EYE_COLORS} onChange={(v) => setColor("eye", v)} />
            <Label>Eyes</Label>
            <Chips options={EYE_STYLES} value={state.eyeStyle} onChange={(v) => set("eyeStyle", v)} />
            <Label>Mouth</Label>
            <Chips options={MOUTH_STYLES} value={state.mouthStyle} onChange={(v) => set("mouthStyle", v)} />
            <Label>Brows</Label>
            <Chips options={BROW_STYLES} value={state.browStyle} onChange={(v) => set("browStyle", v)} />
            <Label>Nose</Label>
            <Chips options={NOSE_STYLES} value={state.noseStyle} onChange={(v) => set("noseStyle", v)} />
            <Slider label="Eye size" value={state.eyes} onChange={(v) => set("eyes", v)} />
            <Slider label="Jaw" left="narrow" right="wide" value={state.jaw} onChange={(v) => set("jaw", v)} />
            <Slider label="Nose width" value={state.nose} onChange={(v) => set("nose", v)} />
            <Slider label="Lips" left="thin" right="full" value={state.lips} onChange={(v) => set("lips", v)} />
          </Section>

          <Section title="Hair">
            <Chips options={HAIR_STYLES} value={state.hair} onChange={(v) => set("hair", v)} />
            <Label>Facial hair</Label>
            <Chips options={BEARDS} value={state.beard} onChange={(v) => set("beard", v)} />
            <ColorRow label="Colour" value={state.colors.hair} presets={HAIR_COLORS} onChange={(v) => setColor("hair", v)} />
          </Section>

          <Section title="Outfit">
            <Label>Top</Label>
            <Chips options={TOPS} value={state.top} onChange={(v) => set("top", v)} />
            <Label>Bottom</Label>
            <Chips options={BOTTOMS} value={state.bottom} onChange={(v) => set("bottom", v)} />
            <Label>Footwear</Label>
            <Chips options={SHOES} value={state.shoes} onChange={(v) => set("shoes", v)} />
            <Label>Gear</Label>
            <div className="flex flex-wrap gap-1.5">
              {ACCESSORIES.map((a) => (
                <button key={a} onClick={() => toggleAcc(a)} className={`chip ${state.accessories.includes(a) ? "chip-on" : ""}`}>{a}</button>
              ))}
            </div>
          </Section>

          <Section title="Render style">
            <Slider label="Pixel size" min={1} max={6} step={1} value={look.pixel} onChange={(v) => setL("pixel", v)} />
            <Slider label="Dither" value={look.dither} onChange={(v) => setL("dither", v)} />
            <Slider label="Colour levels" min={4} max={32} step={1} value={look.levels} onChange={(v) => setL("levels", v)} />
            <Slider label="Gradient contrast" value={look.contrast} onChange={(v) => setL("contrast", v)} />
            <Slider label="Gradient hue shift" value={look.hueShift} onChange={(v) => setL("hueShift", v)} />
            <Label>Scene</Label>
            <Chips options={["stripes", "ground", "plain"] as const} value={look.scene} onChange={(v) => setL("scene", v)} />
            <ColorRow label="Background" value={look.bg} presets={BACKGROUNDS} onChange={(v) => setL("bg", v)} />
          </Section>

          <Section title="Palette texture">
            {swatch && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={swatch} alt="Gradient palette texture" className="w-full h-16 rounded border border-white/10" style={{ imageRendering: "pixelated" }} />
            )}
            <p className="text-xs text-slate-400">Each column is one slot: lit top, shadow bottom.</p>
          </Section>

          <Section title="Export">
            <div className="flex flex-wrap gap-2">
              <button className="btn" onClick={exportGLB}>.glb model</button>
              <button className="btn" onClick={exportPNG}>screenshot</button>
            </div>
            <p className="text-xs text-slate-500">seed {seed}</p>
          </Section>
        </aside>
      )}

      <style>{`
        .btn{pointer-events:auto;background:#2d3248;border:1px solid rgba(255,255,255,.14);padding:.45rem .75rem;border-radius:.4rem;min-height:36px}
        .btn:hover{background:#3a4060}
        .btn-on{background:#3ef2ff22;border-color:#3ef2ff}
        .btn-accent{background:#dc5502;border-color:#dc5502}
        .btn-accent:hover{background:#f06512}
        .chip{background:#2d3248;border:1px solid rgba(255,255,255,.1);padding:.2rem .55rem;border-radius:999px;font-size:.75rem}
        .chip:hover{background:#3a4060}
        .chip-on{background:#3ef2ff22;border-color:#3ef2ff;color:#bff9ff}
        input[type=range]{accent-color:#dc5502;width:100%}
      `}</style>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-xs uppercase tracking-widest text-[#ff8a3d]">{title}</h2>
      {children}
    </section>
  );
}
function Label({ children }: { children: React.ReactNode }) {
  return <div className="text-xs text-slate-400 pt-1">{children}</div>;
}
function Slider({ label, value, onChange, left, right, min = 0, max = 1, step = 0.01 }: { label: string; value: number; onChange: (v: number) => void; left?: string; right?: string; min?: number; max?: number; step?: number }) {
  return (
    <label className="block">
      <div className="flex justify-between text-xs text-slate-300">
        <span>{label}</span>
        {left ? <span className="text-slate-500">{left} ↔ {right}</span> : step >= 1 ? <span className="text-slate-500">{value}</span> : null}
      </div>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(parseFloat(e.target.value))} />
    </label>
  );
}
function Chips<T extends string>({ options, value, onChange }: { options: readonly T[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button key={o} onClick={() => onChange(o)} className={`chip ${o === value ? "chip-on" : ""}`}>{o}</button>
      ))}
    </div>
  );
}
function ColorRow({ label, value, presets, onChange }: { label: string; value: string; presets: string[]; onChange: (v: string) => void }) {
  return (
    <div>
      <div className="flex items-center justify-between text-xs text-slate-300 mb-1">
        <span>{label}</span>
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="w-7 h-5 bg-transparent border-0 cursor-pointer" />
      </div>
      <div className="flex flex-wrap gap-1">
        {presets.map((c) => (
          <button key={c} aria-label={c} onClick={() => onChange(c)} className={`w-5 h-5 rounded-sm border ${c === value ? "border-white" : "border-white/10"}`} style={{ background: c }} />
        ))}
      </div>
    </div>
  );
}
