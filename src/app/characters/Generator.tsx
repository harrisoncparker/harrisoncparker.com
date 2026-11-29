"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { PaletteTexture, PaletteColors, warmSkin } from "./palette";
import { FaceTextures, EYE_STYLES, BROW_STYLES, MOUTH_STYLES } from "./face";
import {
  ACCESSORIES,
  BOTTOMS,
  buildCharacter,
  CharacterParams,
  HAIR_STYLES,
  SHOES,
  TOPS,
  NOSE_STYLES,
  Accessory,
} from "./builder";

const SKIN_TONES = ["#f6d7c3", "#eac0a0", "#d9a582", "#c68863", "#b0744f", "#95603f", "#7a4a2f", "#5e3822", "#462817", "#33200f"];
const HAIR_COLORS = ["#16110d", "#3b2417", "#6b4228", "#a66b3a", "#d9b26f", "#e8e0cf", "#8e8e8e", "#b8322a", "#3a7bd5", "#9b4dca"];
const CLOTH_COLORS = ["#2f6fbf", "#d8573a", "#2a9d8f", "#e9c46a", "#3d405b", "#f4f1de", "#6d597a", "#81b29a", "#1d1e2c", "#c44569", "#ff9f1c", "#5b7065"];
const ACCENT_COLORS = ["#3ef2ff", "#ff3df2", "#7dff4a", "#ffb02e", "#ff3b3b", "#ffffff"];
const EYE_COLORS = ["#2b1a10", "#4a2e1a", "#2f5f8f", "#4f7a3a", "#7a7a7a", "#111111"];

type State = CharacterParams & { colors: PaletteColors };

function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomState(seed: number): State {
  const r = mulberry32(seed);
  const pick = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)];
  const frame = r() < 0.5 ? r() * 0.3 : 0.7 + r() * 0.3;
  const primary = pick(CLOTH_COLORS);
  let secondary = pick(CLOTH_COLORS);
  while (secondary === primary) secondary = pick(CLOTH_COLORS);
  return {
    frame,
    weight: Math.pow(r(), 1.5),
    muscle: r(),
    height: r(),
    jaw: r(),
    nose: r(),
    lips: r(),
    eyes: r(),
    brow: r(),
    eyeStyle: pick(EYE_STYLES),
    browStyle: pick(BROW_STYLES),
    mouthStyle: pick(MOUTH_STYLES),
    noseStyle: pick(NOSE_STYLES),
    hair: pick(HAIR_STYLES),
    top: pick(TOPS),
    bottom: frame > 0.6 && r() < 0.4 ? "skirt" : pick(BOTTOMS),
    shoes: pick(SHOES),
    accessories: ACCESSORIES.filter(() => r() < 0.3),
    colors: {
      skin: pick(SKIN_TONES),
      hair: pick(HAIR_COLORS),
      primary,
      secondary,
      accent: pick(ACCENT_COLORS),
      metal: pick(["#9aa3ad", "#6c7580", "#c9b98f", "#4a4f57"]),
      dark: pick(["#22252b", "#2e2a26", "#1b2233"]),
      eye: pick(EYE_COLORS),
      white: "#ece6dc",
    },
  };
}

export default function Generator() {
  const mountRef = useRef<HTMLDivElement>(null);
  const ctx = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    palette: PaletteTexture;
    mat: THREE.MeshStandardMaterial;
    face: FaceTextures;
    char?: THREE.Group;
  } | null>(null);
  const [seed, setSeed] = useState(1337);
  const [state, setState] = useState<State>(() => randomState(1337));
  const [spin, setSpin] = useState(true);
  const [swatch, setSwatch] = useState("");
  const [ready, setReady] = useState(false);
  const [panelOpen, setPanelOpen] = useState(true);

  // ---- three setup ----
  useEffect(() => {
    const el = mountRef.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.2;
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#1a1d2b");
    scene.fog = new THREE.Fog("#1a1d2b", 6, 14);

    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
    camera.position.set(1.6, 1.5, 3.6);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.95, 0);
    controls.enableDamping = true;
    controls.minDistance = 1;
    controls.maxDistance = 8;
    controls.maxPolarAngle = Math.PI * 0.55;
    controls.autoRotateSpeed = 1.2;

    scene.add(new THREE.HemisphereLight("#d8e8ff", "#4a3f55", 1.9));
    const key = new THREE.DirectionalLight("#fff6ea", 2.4);
    const fill = new THREE.DirectionalLight("#ffffff", 0.8);
    fill.position.set(-1, 1.5, 4);
    scene.add(fill);
    key.position.set(2.5, 4, 3);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = key.shadow.camera.bottom = -1.5;
    key.shadow.camera.right = key.shadow.camera.top = 1.5;
    key.shadow.bias = -0.0005;
    scene.add(key);
    const rim = new THREE.DirectionalLight("#5fd4ff", 1.6);
    rim.position.set(-3, 2, -3);
    scene.add(rim);

    // low-poly platform
    const floorMat = new THREE.MeshStandardMaterial({ color: "#2a2f45", flatShading: true, roughness: 0.9 });
    const floor = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1, 0.08, 8), floorMat);
    floor.position.y = -0.04;
    floor.receiveShadow = true;
    scene.add(floor);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.92, 0.012, 3, 8),
      new THREE.MeshBasicMaterial({ color: "#3ef2ff" })
    );
    ring.rotation.x = Math.PI / 2;
    ring.rotation.z = Math.PI / 8;
    ring.position.y = 0.002;
    scene.add(ring);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(20, 8), new THREE.MeshStandardMaterial({ color: "#1f2333", roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.08;
    ground.receiveShadow = true;
    scene.add(ground);

    const palette = new PaletteTexture();
    const mat = new THREE.MeshStandardMaterial({
      map: palette.map,
      emissiveMap: palette.emissiveMap,
      emissive: new THREE.Color("#ffffff"),
      emissiveIntensity: 1.4,
      flatShading: true,
      roughness: 0.75,
      metalness: 0.05,
      side: THREE.DoubleSide,
    });
    const face = new FaceTextures();
    ctx.current = { renderer, scene, camera, controls, palette, mat, face };
    face.load().then(() => setReady(true)).catch((e) => console.error("face PNGs failed to load", e));
    (ctx.current as unknown as { ring: THREE.Mesh }).ring = ring;

    const resize = () => {
      const { clientWidth: w, clientHeight: h } = el;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);

    let raf = 0;
    const tick = () => {
      controls.update();
      renderer.render(scene, camera);
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      renderer.dispose();
      el.removeChild(renderer.domElement);
      ctx.current = null;
    };
  }, []);

  // ---- rebuild character on change ----
  useEffect(() => {
    const c = ctx.current;
    if (!c || !ready) return;
    c.palette.update(state.colors);
    c.face.update({
      eye: state.eyeStyle,
      brow: state.browStyle,
      mouth: state.mouthStyle,
      eyeColor: state.colors.eye,
      hairColor: state.colors.hair,
      lipColor: warmSkin(state.colors.skin, new THREE.Color(state.colors.skin).getHSL({ h: 0, s: 0, l: 0 }).l < 0.3 ? -0.25 : 0.12),
    });
    setSwatch(c.palette.dataURL());
    ((c as unknown as { ring: THREE.Mesh }).ring.material as THREE.MeshBasicMaterial).color.set(state.colors.accent);
    if (c.char) {
      c.scene.remove(c.char);
      c.char.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    }
    c.char = buildCharacter(state, { body: c.mat, ...c.face.materials });
    c.scene.add(c.char);
  }, [state, ready]);

  useEffect(() => {
    if (ctx.current) ctx.current.controls.autoRotate = spin;
  }, [spin]);

  const set = <K extends keyof State>(key: K, v: State[K]) => setState((s) => ({ ...s, [key]: v }));
  const setColor = (slot: keyof PaletteColors, v: string) => setState((s) => ({ ...s, colors: { ...s.colors, [slot]: v } }));
  const toggleAcc = (a: Accessory) =>
    setState((s) => ({ ...s, accessories: s.accessories.includes(a) ? s.accessories.filter((x) => x !== a) : [...s.accessories, a] }));

  const randomize = useCallback((keepColors = false) => {
    const n = Math.floor(Math.random() * 1e9);
    setSeed(n);
    setState((s) => {
      const r = randomState(n);
      return keepColors ? { ...r, colors: { ...r.colors, primary: s.colors.primary, secondary: s.colors.secondary } } : r;
    });
  }, []);

  const download = (blob: Blob, name: string) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const exportGLB = () => {
    const c = ctx.current;
    if (!c?.char) return;
    new GLTFExporter().parse(
      c.char,
      (res) => download(new Blob([res as ArrayBuffer], { type: "model/gltf-binary" }), `character-${seed}.glb`),
      (err) => console.error(err),
      { binary: true }
    );
  };
  const focus = (part: "head" | "body") => {
    const c = ctx.current;
    if (!c) return;
    const head = part === "head";
    const y = head ? 1.6 * (c.char?.scale.y ?? 1) : 0.95;
    const dir = c.camera.position.clone().sub(c.controls.target).setY(0).normalize();
    c.controls.target.set(0, y, 0);
    c.camera.position.set(dir.x * (head ? 1.0 : 3.9), y + (head ? 0.05 : 0.5), dir.z * (head ? 1.0 : 3.9));
  };
  const exportPNG = () => ctx.current?.renderer.domElement.toBlob((b) => b && download(b, `character-${seed}.png`));
  const exportSwatch = () => ctx.current?.palette.canvas.toBlob((b) => b && download(b, `palette-${seed}.png`));

  return (
    <div className="fixed inset-0 flex flex-col md:flex-row bg-[#1a1d2b] text-slate-100 font-[family-name:var(--font-chivo-mono)] text-sm">
      <div ref={mountRef} className="relative flex-1 min-h-[50dvh]">
        <div className="absolute top-3 left-3 right-3 flex flex-wrap gap-2 pointer-events-none">
          <h1 className="text-base md:text-lg tracking-wide pointer-events-auto mr-auto">LOW·POLY / CHARACTER GEN</h1>
          <button onClick={() => setPanelOpen((o) => !o)} className="md:hidden pointer-events-auto btn">
            {panelOpen ? "Hide panel" : "Show panel"}
          </button>
        </div>
        <div className="absolute bottom-3 left-3 flex flex-wrap gap-2">
          <button className="btn btn-accent" onClick={() => randomize()}>⟳ Randomize</button>
          <button className="btn" onClick={() => randomize(true)}>⟳ Keep colours</button>
          <button className="btn" onClick={() => focus("head")}>◎ Face</button>
          <button className="btn" onClick={() => focus("body")}>◎ Body</button>
          <button className="btn" onClick={() => setSpin((v) => !v)}>{spin ? "❚❚ Spin" : "▶ Spin"}</button>
        </div>
        <p className="absolute bottom-3 right-3 text-xs text-slate-400 hidden md:block">drag to orbit · scroll to zoom</p>
      </div>

      {panelOpen && (
        <aside className="md:w-80 max-h-[50dvh] md:max-h-none overflow-y-auto bg-[#232739] border-t md:border-t-0 md:border-l border-white/10 p-4 space-y-5">
          <Section title="Clothing colours">
            <ColorRow label="Primary" value={state.colors.primary} presets={CLOTH_COLORS} onChange={(v) => setColor("primary", v)} />
            <ColorRow label="Secondary" value={state.colors.secondary} presets={CLOTH_COLORS} onChange={(v) => setColor("secondary", v)} />
            <ColorRow label="Glow accent" value={state.colors.accent} presets={ACCENT_COLORS} onChange={(v) => setColor("accent", v)} />
            <ColorRow label="Metal" value={state.colors.metal} presets={["#9aa3ad", "#6c7580", "#c9b98f", "#4a4f57"]} onChange={(v) => setColor("metal", v)} />
          </Section>

          <Section title="Body">
            <Slider label="Frame" left="masc" right="fem" value={state.frame} onChange={(v) => set("frame", v)} />
            <Slider label="Weight" left="slim" right="heavy" value={state.weight} onChange={(v) => set("weight", v)} />
            <Slider label="Muscle" value={state.muscle} onChange={(v) => set("muscle", v)} />
            <Slider label="Height" left="short" right="tall" value={state.height} onChange={(v) => set("height", v)} />
          </Section>

          <Section title="Skin, face & features">
            <ColorRow label="Skin tone" value={state.colors.skin} presets={SKIN_TONES} onChange={(v) => setColor("skin", v)} />
            <ColorRow label="Eyes" value={state.colors.eye} presets={EYE_COLORS} onChange={(v) => setColor("eye", v)} />
            <Slider label="Jaw" left="narrow" right="wide" value={state.jaw} onChange={(v) => set("jaw", v)} />
            <Label>Eyes</Label>
            <Chips options={EYE_STYLES} value={state.eyeStyle} onChange={(v) => set("eyeStyle", v)} />
            <Slider label="Eye size" value={state.eyes} onChange={(v) => set("eyes", v)} />
            <Label>Brows</Label>
            <Chips options={BROW_STYLES} value={state.browStyle} onChange={(v) => set("browStyle", v)} />
            <Slider label="Brow weight" value={state.brow} onChange={(v) => set("brow", v)} />
            <Label>Nose</Label>
            <Chips options={NOSE_STYLES} value={state.noseStyle} onChange={(v) => set("noseStyle", v)} />
            <Slider label="Nose width" left="narrow" right="wide" value={state.nose} onChange={(v) => set("nose", v)} />
            <Label>Mouth</Label>
            <Chips options={MOUTH_STYLES} value={state.mouthStyle} onChange={(v) => set("mouthStyle", v)} />
            <Slider label="Lips" left="thin" right="full" value={state.lips} onChange={(v) => set("lips", v)} />
          </Section>

          <Section title="Hair">
            <Chips options={HAIR_STYLES} value={state.hair} onChange={(v) => set("hair", v)} />
            <ColorRow label="Colour" value={state.colors.hair} presets={HAIR_COLORS} onChange={(v) => setColor("hair", v)} />
          </Section>

          <Section title="Outfit modules">
            <Label>Top</Label>
            <Chips options={TOPS} value={state.top} onChange={(v) => set("top", v)} />
            <Label>Bottom</Label>
            <Chips options={BOTTOMS} value={state.bottom} onChange={(v) => set("bottom", v)} />
            <Label>Footwear</Label>
            <Chips options={SHOES} value={state.shoes} onChange={(v) => set("shoes", v)} />
            <Label>Gear</Label>
            <div className="flex flex-wrap gap-1.5">
              {ACCESSORIES.map((a) => (
                <button key={a} onClick={() => toggleAcc(a)} className={`chip ${state.accessories.includes(a) ? "chip-on" : ""}`}>
                  {a}
                </button>
              ))}
            </div>
          </Section>

          <Section title="Palette texture">
            {swatch && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={swatch} alt="Gradient palette texture" className="w-full h-16 rounded border border-white/10" style={{ imageRendering: "pixelated" }} />
            )}
            <p className="text-xs text-slate-400">skin · hair · primary · secondary · glow · metal · dark · iris · sclera · warm skin</p>
          </Section>

          <Section title="Export">
            <div className="flex flex-wrap gap-2">
              <button className="btn" onClick={exportGLB}>.glb model</button>
              <button className="btn" onClick={exportPNG}>screenshot</button>
              <button className="btn" onClick={exportSwatch}>palette.png</button>
            </div>
            <p className="text-xs text-slate-500">seed {seed}</p>
          </Section>
        </aside>
      )}

      <style>{`
        .btn{pointer-events:auto;background:#2d3248;border:1px solid rgba(255,255,255,.12);padding:.4rem .7rem;border-radius:.4rem}
        .btn:hover{background:#3a4060}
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
function Slider({ label, value, onChange, left, right }: { label: string; value: number; onChange: (v: number) => void; left?: string; right?: string }) {
  return (
    <label className="block">
      <div className="flex justify-between text-xs text-slate-300">
        <span>{label}</span>
        {left && <span className="text-slate-500">{left} ↔ {right}</span>}
      </div>
      <input type="range" min={0} max={1} step={0.01} value={value} onChange={(e) => onChange(parseFloat(e.target.value))} />
    </label>
  );
}
function Chips<T extends string>({ options, value, onChange }: { options: readonly T[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button key={o} onClick={() => onChange(o)} className={`chip ${o === value ? "chip-on" : ""}`}>
          {o}
        </button>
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
          <button
            key={c}
            aria-label={c}
            onClick={() => onChange(c)}
            className={`w-5 h-5 rounded-sm border ${c === value ? "border-white" : "border-white/10"}`}
            style={{ background: c }}
          />
        ))}
      </div>
    </div>
  );
}
