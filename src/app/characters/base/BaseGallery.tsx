"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { buildBody, shadeBody, BodyParams } from "./body";

type Variant = { id: string; name: string; note: string; p: Omit<BodyParams, "seg"> };

const REALISTIC: Variant[] = [
  { id: "A", name: "Masc, average", note: "7.3 heads", p: { frame: 0.05, weight: 0.3, muscle: 0.4, heads: 7.3, height: 1.78, legs: 0.5 } },
  { id: "B", name: "Fem, average", note: "7.2 heads", p: { frame: 0.95, weight: 0.3, muscle: 0.3, heads: 7.2, height: 1.66, legs: 0.5 } },
  { id: "C", name: "Androgynous, slim", note: "long legs", p: { frame: 0.5, weight: 0.08, muscle: 0.2, heads: 7.4, height: 1.72, legs: 0.65 } },
  { id: "D", name: "Masc, heavy", note: "7 heads", p: { frame: 0.1, weight: 0.9, muscle: 0.3, heads: 7, height: 1.76, legs: 0.45 } },
  { id: "E", name: "Fem, heavy", note: "7 heads", p: { frame: 0.9, weight: 0.85, muscle: 0.2, heads: 7, height: 1.64, legs: 0.45 } },
  { id: "F", name: "Masc, muscular", note: "7.5 heads", p: { frame: 0, weight: 0.35, muscle: 1, heads: 7.5, height: 1.86, legs: 0.5 } },
  { id: "G", name: "Fem, athletic", note: "long legs", p: { frame: 0.85, weight: 0.2, muscle: 0.75, heads: 7.3, height: 1.72, legs: 0.65 } },
];
const STYLISED: Variant[] = [
  { id: "H", name: "Stylised masc", note: "5.5 heads", p: { frame: 0.1, weight: 0.35, muscle: 0.4, heads: 5.5, height: 1.6, legs: 0.5 } },
  { id: "I", name: "Stylised fem", note: "5.5 heads", p: { frame: 0.9, weight: 0.3, muscle: 0.3, heads: 5.5, height: 1.55, legs: 0.7 } },
  { id: "J", name: "Stylised stocky", note: "5 heads, short legs", p: { frame: 0.4, weight: 0.7, muscle: 0.5, heads: 5, height: 1.45, legs: 0.25 } },
  { id: "K", name: "Child", note: "4.6 heads", p: { frame: 0.5, weight: 0.3, muscle: 0.1, heads: 4.6, height: 1.15, legs: 0.5 } },
  { id: "L", name: "Chibi", note: "3.4 heads", p: { frame: 0.5, weight: 0.4, muscle: 0.2, heads: 3.4, height: 1.0, legs: 0.5 } },
];
const ALL = [...REALISTIC, ...STYLISED];

type View = "shaded" | "silhouette" | "wireframe";

export default function BaseGallery() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cellRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [view, setView] = useState<View>("shaded");
  const [seg, setSeg] = useState(16);
  const [spin, setSpin] = useState(true);
  const [tris, setTris] = useState<Record<string, number>>({});
  const st = useRef({ angle: 0.5, spin: true, view: "shaded" as View, drag: null as null | number });
  const models = useRef<Record<string, { scene: THREE.Scene; root: THREE.Group; shaded: THREE.Mesh; sil: THREE.Mesh; wire: THREE.LineSegments }>>({});

  useEffect(() => {
    st.current.spin = spin;
  }, [spin]);
  useEffect(() => {
    st.current.view = view;
  }, [view]);

  // build all models whenever detail changes
  useEffect(() => {
    const counts: Record<string, number> = {};
    const shadedMat = new THREE.MeshBasicMaterial({ vertexColors: true });
    const silMat = new THREE.MeshBasicMaterial({ color: "#16161c" });
    const wireMat = new THREE.LineBasicMaterial({ color: "#1d2a30", transparent: true, opacity: 0.45 });
    const shadowMat = new THREE.MeshBasicMaterial({ color: "#000", transparent: true, opacity: 0.18, depthWrite: false });
    for (const v of ALL) {
      const g = buildBody({ ...v.p, seg });
      shadeBody(g, "#d8b49a", 0.6);
      counts[v.id] = g.attributes.position.count / 3;
      const scene = new THREE.Scene();
      const root = new THREE.Group();
      const shaded = new THREE.Mesh(g, shadedMat);
      const sil = new THREE.Mesh(g, silMat);
      const wire = new THREE.LineSegments(new THREE.WireframeGeometry(g), wireMat);
      root.add(shaded, sil, wire);
      const sh = new THREE.Mesh(new THREE.CircleGeometry(0.28 * (v.p.height / 1.75) + 0.05, 12), shadowMat);
      sh.rotation.x = -Math.PI / 2;
      sh.scale.y = 0.55;
      sh.position.y = 0.001;
      scene.add(sh, root);
      models.current[v.id] = { scene, root, shaded, sil, wire };
    }
    setTris(counts);
    return () => {
      for (const k of Object.keys(models.current)) {
        const mdl = models.current[k];
        mdl.shaded.geometry.dispose();
        mdl.wire.geometry.dispose();
      }
      models.current = {};
    };
  }, [seg]);

  // one renderer, one viewport per cell
  useEffect(() => {
    const canvas = canvasRef.current!;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setScissorTest(true);
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 20);
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      if (st.current.spin && st.current.drag === null) st.current.angle += dt * 0.5;
      const W = canvas.clientWidth, Hh = canvas.clientHeight;
      if (canvas.width !== Math.floor(W * renderer.getPixelRatio()) || canvas.height !== Math.floor(Hh * renderer.getPixelRatio())) renderer.setSize(W, Hh, false);
      renderer.setScissor(0, 0, W, Hh);
      renderer.setClearColor(st.current.view === "silhouette" ? "#efe9df" : "#4f8f94");
      renderer.clear();
      for (const v of ALL) {
        const el = cellRefs.current[v.id];
        const mdl = models.current[v.id];
        if (!el || !mdl) continue;
        const r = el.getBoundingClientRect();
        if (r.bottom < 0 || r.top > Hh || r.width < 2) continue;
        const vw = st.current.view;
        mdl.shaded.visible = vw !== "silhouette";
        mdl.sil.visible = vw === "silhouette";
        mdl.wire.visible = vw === "wireframe";
        mdl.root.rotation.y = st.current.angle;
        const aspect = r.width / r.height;
        const hgt = 2.05;
        cam.top = hgt / 2;
        cam.bottom = -hgt / 2;
        cam.left = (-hgt / 2) * aspect;
        cam.right = (hgt / 2) * aspect;
        cam.position.set(0, 0.95, 6);
        cam.lookAt(0, 0.95, 0);
        cam.updateProjectionMatrix();
        const bottom = Hh - r.bottom;
        renderer.setViewport(r.left, bottom, r.width, r.height);
        renderer.setScissor(r.left, bottom, r.width, r.height);
        renderer.render(mdl.scene, cam);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      renderer.dispose();
    };
  }, []);

  const onDown = (e: React.PointerEvent) => {
    st.current.drag = e.clientX;
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    if (st.current.drag === null) return;
    st.current.angle += (e.clientX - st.current.drag) * 0.012;
    st.current.drag = e.clientX;
  };
  const onUp = () => (st.current.drag = null);

  const cell = (v: Variant) => (
    <div key={v.id} className="bg-cell">
      <div ref={(el) => { cellRefs.current[v.id] = el; }} className="bg-stage" />
      <div className="bg-label">
        <b>{v.id}</b> {v.name}
        <span>{v.note} · {tris[v.id] ?? "…"} tris</span>
      </div>
    </div>
  );

  return (
    <div className="bg-root" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      <canvas ref={canvasRef} className="bg-canvas" />
      <header className="bg-head">
        <h1>Base body forms</h1>
        <p>One continuous mesh each: arms grow from a shoulder socket and legs from the hip ring, with a gap between the thighs. Drag to turn them.</p>
        <div className="bg-controls">
          {(["shaded", "silhouette", "wireframe"] as View[]).map((v) => (
            <button key={v} className={view === v ? "on" : ""} onClick={() => setView(v)}>{v}</button>
          ))}
          <span className="sep" />
          {[16, 24].map((n) => (
            <button key={n} className={seg === n ? "on" : ""} onClick={() => setSeg(n)}>{n === 16 ? "medium detail" : "high detail"}</button>
          ))}
          <span className="sep" />
          <button className={spin ? "on" : ""} onClick={() => setSpin((s) => !s)}>{spin ? "spinning" : "spin"}</button>
          <button onClick={() => { setSpin(false); st.current.angle = 0; }}>front</button>
          <button onClick={() => { setSpin(false); st.current.angle = Math.PI / 2; }}>side</button>
        </div>
      </header>
      <h2 className="bg-h2">Realistic proportions</h2>
      <div className="bg-grid">{REALISTIC.map(cell)}</div>
      <h2 className="bg-h2">Stylised proportions</h2>
      <div className="bg-grid">{STYLISED.map(cell)}</div>
      <style>{`
        .bg-root{position:relative;min-height:100dvh;background:transparent;color:#eef3f2;font-family:var(--font-chivo-mono),ui-monospace,monospace;padding:16px max(16px,3vw) 40px;touch-action:pan-y;user-select:none}
        .bg-canvas{position:fixed;inset:0;width:100vw;height:100vh;z-index:0;display:block;pointer-events:none}
        .bg-head,.bg-h2,.bg-grid{position:relative;z-index:1}
        .bg-head h1{font-size:clamp(24px,3vw,36px);line-height:1.1;margin:4px 0 6px}
        .bg-head p{max-width:70ch;font-size:14px;opacity:.85;margin:0 0 12px}
        .bg-controls{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
        .bg-controls button{background:#1f3236cc;border:1px solid #ffffff33;color:inherit;padding:6px 10px;border-radius:999px;font:inherit;font-size:13px;cursor:pointer;min-height:34px}
        .bg-controls button.on{background:#ffe7d1;color:#1b1b1b;border-color:#ffe7d1}
        .bg-controls .sep{width:8px}
        .bg-h2{font-size:14px;font-weight:600;margin:22px 0 8px;letter-spacing:.02em}
        .bg-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px}
        .bg-cell{border:1px solid #ffffff2a;border-radius:10px;overflow:hidden;background:transparent}
        .bg-stage{aspect-ratio:9/16;width:100%}
        .bg-label{padding:6px 8px 8px;font-size:13px;background:#14262acc;line-height:1.35}
        .bg-label b{display:inline-block;min-width:1.3em;color:#ffcf9e}
        .bg-label span{display:block;font-size:12px;opacity:.7}
      `}</style>
    </div>
  );
}
