"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { buildHuman, paintHuman, HumanParams, HumanMesh } from "./human";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { loadBase, buildFromBase, baseUrl } from "./quat";

type View = "suit" | "skin" | "silhouette" | "wireframe";
type Cell = { id: string; label: string; p: Omit<HumanParams, "detail">; skin: string; angle?: number };

const SUIT = "#6f6c6e";
const BASE: Cell[] = [
  { id: "mf", label: "Masculine base, front", p: { sex: 0, weight: 0.5, muscle: 0.5, height: 1.8 }, skin: "#dd997a", angle: 0 },
  { id: "ms", label: "Masculine base, side", p: { sex: 0, weight: 0.5, muscle: 0.5, height: 1.8 }, skin: "#dd997a", angle: Math.PI / 2 },
  { id: "ff", label: "Feminine base, front", p: { sex: 1, weight: 0.5, muscle: 0.5, height: 1.68 }, skin: "#dd997a", angle: 0 },
  { id: "fs", label: "Feminine base, side", p: { sex: 1, weight: 0.5, muscle: 0.5, height: 1.68 }, skin: "#dd997a", angle: Math.PI / 2 },
];
const MEN: Cell[] = [
  { id: "m1", label: "Slim", p: { sex: 0, weight: 0.35, muscle: 0.45, height: 1.78 }, skin: "#e6b08f" },
  { id: "m2", label: "Lean", p: { sex: 0, weight: 0.3, muscle: 0.5, height: 1.81 }, skin: "#6b4430" },
  { id: "m3", label: "Average", p: { sex: 0, weight: 0.48, muscle: 0.45, height: 1.76 }, skin: "#f0c2a0" },
  { id: "m4", label: "Slight", p: { sex: 0, weight: 0.25, muscle: 0.35, height: 1.73 }, skin: "#e8b896" },
  { id: "m5", label: "Broad, muscular", p: { sex: 0, weight: 0.62, muscle: 1, height: 1.86 }, skin: "#d9a07a" },
  { id: "m6", label: "Older", p: { sex: 0, weight: 0.58, muscle: 0.4, height: 1.77, age: 0.9 }, skin: "#e0ad8e" },
  { id: "m7", label: "Athletic", p: { sex: 0, weight: 0.38, muscle: 0.75, height: 1.8 }, skin: "#b7764f" },
];
const WOMEN: Cell[] = [
  { id: "f1", label: "Athletic, slim", p: { sex: 1, weight: 0.35, muscle: 0.55, height: 1.68 }, skin: "#efc0a0" },
  { id: "f2", label: "Curvy", p: { sex: 1, weight: 0.58, muscle: 0.4, height: 1.7 }, skin: "#5a3826" },
  { id: "f3", label: "Average", p: { sex: 1, weight: 0.45, muscle: 0.45, height: 1.69 }, skin: "#f3c9ad" },
  { id: "f4", label: "Slim", p: { sex: 1, weight: 0.3, muscle: 0.4, height: 1.65 }, skin: "#e9b999" },
  { id: "f5", label: "Heavy", p: { sex: 1, weight: 1, muscle: 0.35, height: 1.67 }, skin: "#c98e6a" },
  { id: "f6", label: "Slim, tall", p: { sex: 1, weight: 0.3, muscle: 0.45, height: 1.74 }, skin: "#f2cdb2" },
  { id: "f7", label: "Athletic", p: { sex: 1, weight: 0.4, muscle: 0.62, height: 1.7 }, skin: "#9c6447" },
];
const ALL = [...BASE, ...MEN, ...WOMEN];

type Source = "mesh" | "procedural";

export default function HumanGallery({ assetDir = "/characters/base-meshes/" }: { assetDir?: string | Record<string, string> }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cellRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [view, setView] = useState<View>("suit");
  const [detail, setDetail] = useState<HumanParams["detail"]>("high");
  const [custom, setCustom] = useState<Omit<HumanParams, "detail">>({ sex: 0.5, weight: 0.5, muscle: 0.5, height: 1.75, age: 0.3 });
  const [tris, setTris] = useState(0);
  const [source, setSource] = useState<Source>("mesh");
  const [loaded, setLoaded] = useState(0);
  const gltfs = useRef<Record<string, GLTF>>({});
  const st = useRef({ offset: 0, view: "suit" as View, drag: null as null | number });
  const scenes = useRef<Record<string, { scene: THREE.Scene; root: THREE.Group; mesh: THREE.Mesh; sil: THREE.Mesh; wire: THREE.LineSegments; base: number }>>({});
  const mats = useRef({
    vc: new THREE.MeshBasicMaterial({ vertexColors: true }),
    sil: new THREE.MeshBasicMaterial({ color: "#1c1b20" }),
    wire: new THREE.LineBasicMaterial({ color: "#26252b", transparent: true, opacity: 0.35 }),
    shadow: new THREE.MeshBasicMaterial({ color: "#000", transparent: true, opacity: 0.1, depthWrite: false }),
  });

  useEffect(() => {
    st.current.view = view;
  }, [view]);

  const make = (id: string, c: { p: Omit<HumanParams, "detail">; skin: string; angle?: number }, v: View) => {
    const old = scenes.current[id];
    if (old) {
      old.mesh.geometry.dispose();
      old.wire.geometry.dispose();
    }
    const params = { ...c.p, detail };
    const m: HumanMesh = source === "mesh" ? buildFromBase(gltfs.current[baseUrl(assetDir, params.sex, detail)], params) : buildHuman(params);
    paintHuman(m, v === "skin" ? { suit: c.skin, skin: c.skin } : { suit: SUIT, skin: c.skin }, 0.55);
    const scene = new THREE.Scene();
    const root = new THREE.Group();
    const mesh = new THREE.Mesh(m.geometry, mats.current.vc);
    const sil = new THREE.Mesh(m.geometry, mats.current.sil);
    const wire = new THREE.LineSegments(new THREE.WireframeGeometry(m.geometry), mats.current.wire);
    root.add(mesh, sil, wire);
    const sh = new THREE.Mesh(new THREE.CircleGeometry(0.32, 24), mats.current.shadow);
    sh.rotation.x = -Math.PI / 2;
    sh.scale.y = 0.45;
    scene.add(sh, root);
    scenes.current[id] = { scene, root, mesh, sil, wire, base: c.angle ?? 0 };
    return m.geometry.attributes.position.count / 3;
  };

  // build (or rebuild) every model when detail or colour mode changes
  const colourMode = view === "skin" ? "skin" : "suit";
  // load the adapted meshes for this detail level
  useEffect(() => {
    if (source !== "mesh") return;
    const urls = [0, 1].map((s) => baseUrl(assetDir, s, detail));
    let live = true;
    Promise.all(urls.map(loadBase)).then((gs) => {
      if (!live) return;
      urls.forEach((u, i) => (gltfs.current[u] = gs[i]));
      setLoaded((n) => n + 1);
    }).catch((e) => console.error("base meshes failed to load", e));
    return () => {
      live = false;
    };
  }, [source, detail, assetDir]);
  const ready = source === "procedural" || [0, 1].every((s) => gltfs.current[baseUrl(assetDir, s, detail)]);
  useEffect(() => {
    if (!ready) return;
    for (const c of ALL) make(c.id, c, colourMode);
    setTris(make("custom", { p: custom, skin: "#dd997a" }, colourMode));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail, colourMode, source, loaded, ready]);
  useEffect(() => {
    if (!ready) return;
    setTris(make("custom", { p: custom, skin: "#dd997a" }, colourMode));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [custom]);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setScissorTest(true);
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 20);
    let raf = 0;
    const tick = () => {
      const W = canvas.clientWidth, Hh = canvas.clientHeight;
      const pr = renderer.getPixelRatio();
      if (canvas.width !== Math.floor(W * pr) || canvas.height !== Math.floor(Hh * pr)) renderer.setSize(W, Hh, false);
      const vw = st.current.view;
      renderer.setScissor(0, 0, W, Hh);
      renderer.setClearColor("#cccbcb");
      renderer.clear();
      for (const id of Object.keys(scenes.current)) {
        const el = cellRefs.current[id];
        const s = scenes.current[id];
        if (!el || !s) continue;
        const r = el.getBoundingClientRect();
        if (r.bottom < 0 || r.top > Hh || r.width < 2) continue;
        s.mesh.visible = vw !== "silhouette";
        s.sil.visible = vw === "silhouette";
        s.wire.visible = vw === "wireframe";
        s.root.rotation.y = s.base + st.current.offset;
        const aspect = r.width / r.height, hgt = 2.0;
        cam.top = hgt / 2;
        cam.bottom = -hgt / 2;
        cam.left = (-hgt / 2) * aspect;
        cam.right = (hgt / 2) * aspect;
        cam.position.set(0, 0.94, 6);
        cam.lookAt(0, 0.94, 0);
        cam.updateProjectionMatrix();
        const bottom = Hh - r.bottom;
        renderer.setViewport(r.left, bottom, r.width, r.height);
        renderer.setScissor(r.left, bottom, r.width, r.height);
        renderer.render(s.scene, cam);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      renderer.dispose();
    };
  }, []);

  const stage = (id: string, label: string, cls = "") => (
    <div key={id} className={`hg-cell ${cls}`}>
      <div ref={(el) => { cellRefs.current[id] = el; }} className="hg-stage" />
      <div className="hg-label">{label}</div>
    </div>
  );
  const slider = (key: keyof typeof custom, label: string, min: number, max: number, step: number, ends?: [string, string]) => (
    <label className="hg-slider" key={key}>
      <span>{label}{ends ? <em>{ends[0]} ↔ {ends[1]}</em> : <em>{custom[key]?.toFixed(2)} m</em>}</span>
      <input type="range" min={min} max={max} step={step} value={custom[key] ?? 0} onChange={(e) => setCustom((c) => ({ ...c, [key]: parseFloat(e.target.value) }))} />
    </label>
  );

  return (
    <div
      className="hg-root"
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest("input,button")) return;
        st.current.drag = e.clientX;
      }}
      onPointerMove={(e) => {
        if (st.current.drag === null) return;
        st.current.offset += (e.clientX - st.current.drag) * 0.012;
        st.current.drag = e.clientX;
      }}
      onPointerUp={() => (st.current.drag = null)}
      onPointerLeave={() => (st.current.drag = null)}
    >
      <canvas ref={canvasRef} className="hg-canvas" />
      <header className="hg-head">
        <h1>Base human, one mesh</h1>
        <p>Adapted CC0 mesh: Quaternius &ldquo;Universal Base Characters&rdquo; (Regular male and female), simplified to low poly, posed into the A-pose and reshaped per body type. Procedural: one body measured from your reference. Drag to turn every model.</p>
        <div className="hg-controls">
          {(["mesh", "procedural"] as Source[]).map((v) => (
            <button key={v} className={source === v ? "on" : ""} onClick={() => setSource(v)}>{v === "mesh" ? "adapted CC0 mesh" : "procedural"}</button>
          ))}
          <span className="sep" />
          {(["suit", "skin", "silhouette", "wireframe"] as View[]).map((v) => (
            <button key={v} className={view === v ? "on" : ""} onClick={() => setView(v)}>{v === "suit" ? "bodysuit" : v === "skin" ? "skin only" : v}</button>
          ))}
          <span className="sep" />
          {(["medium", "high", "ultra"] as const).map((d) => (
            <button key={d} className={detail === d ? "on" : ""} onClick={() => setDetail(d)}>{d === "ultra" ? "very high" : d}</button>
          ))}
          <span className="sep" />
          <button onClick={() => (st.current.offset = 0)}>reset turn</button>
        </div>
      </header>

      <h2>Base models</h2>
      <div className="hg-grid hg-base">{BASE.map((c) => stage(c.id, c.label))}</div>

      <h2>Masculine variations</h2>
      <div className="hg-grid">{MEN.map((c) => stage(c.id, c.label))}</div>
      <h2>Feminine variations</h2>
      <div className="hg-grid">{WOMEN.map((c) => stage(c.id, c.label))}</div>

      <h2>Try a body</h2>
      <div className="hg-try">
        {stage("custom", `${tris} triangles`, "hg-big")}
        <div className="hg-panel">
          {slider("sex", "Frame", 0, 1, 0.01, ["masculine", "feminine"])}
          {slider("weight", "Weight", 0, 1, 0.01, ["slim", "heavy"])}
          {slider("muscle", "Muscle", 0, 1, 0.01, ["soft", "muscular"])}
          {slider("age", "Age", 0, 1, 0.01, ["young", "old"])}
          {slider("height", "Height", 1.5, 1.95, 0.01)}
        </div>
      </div>

      <style>{`
        .hg-root{position:relative;min-height:100dvh;color:#1d1c21;font-family:var(--font-chivo-mono),ui-monospace,monospace;padding:16px max(16px,3vw) 40px;touch-action:pan-y;user-select:none}
        .hg-canvas{position:fixed;inset:0;width:100vw;height:100vh;z-index:0;display:block;pointer-events:none}
        .hg-head,.hg-root h2,.hg-grid,.hg-try{position:relative;z-index:1}
        .hg-head h1{font-size:clamp(24px,3vw,36px);line-height:1.1;margin:4px 0 6px}
        .hg-head p{max-width:76ch;font-size:14px;margin:0 0 12px}
        .hg-controls{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
        .hg-controls button{background:#ffffffb0;border:1px solid #00000020;color:inherit;padding:6px 10px;border-radius:999px;font:inherit;font-size:13px;cursor:pointer;min-height:34px}
        .hg-controls button.on{background:#3d3a40;color:#fff;border-color:#3d3a40}
        .hg-controls .sep{width:8px}
        .hg-root h2{font-size:14px;font-weight:600;margin:22px 0 8px}
        .hg-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:8px}
        .hg-base{grid-template-columns:repeat(4,minmax(0,1fr))}
        @media(max-width:900px){.hg-grid{grid-template-columns:repeat(4,minmax(0,1fr))}}
        @media(max-width:560px){.hg-grid,.hg-base{grid-template-columns:repeat(2,minmax(0,1fr))}}
        .hg-cell{border:1px solid #00000014;border-radius:10px;overflow:hidden}
        .hg-stage{aspect-ratio:9/17;width:100%}
        .hg-base .hg-stage{aspect-ratio:3/4}
        .hg-label{padding:5px 8px 7px;font-size:12px;background:#ffffff88}
        .hg-try{display:grid;grid-template-columns:minmax(0,320px) minmax(0,1fr);gap:16px;align-items:start}
        @media(max-width:620px){.hg-try{grid-template-columns:minmax(0,1fr)}}
        .hg-panel{display:grid;gap:12px;background:#ffffff88;border-radius:10px;padding:14px}
        .hg-slider{display:grid;gap:4px;font-size:13px}
        .hg-slider span{display:flex;justify-content:space-between;gap:8px}
        .hg-slider em{font-style:normal;opacity:.6}
        .hg-slider input{width:100%;accent-color:#3d3a40}
      `}</style>
    </div>
  );
}
