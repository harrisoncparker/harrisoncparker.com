"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { shadeBody } from "./body";
import { buildSimpleMale } from "./simple";

interface Props {
  build?: (detail: string) => THREE.BufferGeometry;
  title?: string;
  height?: number;
  details?: { id: string; label: string }[];
  defaultDetail?: string;
}

type View = "shaded" | "silhouette" | "wireframe";
const VIEWS = [
  { id: "front", label: "Front", angle: 0 },
  { id: "three", label: "Three-quarter", angle: -Math.PI / 4 },
  { id: "side", label: "Side", angle: -Math.PI / 2 },
  { id: "back", label: "Back", angle: Math.PI },
];

const SIMPLE_DETAILS = [
  { id: "12", label: "low (12-sided)" },
  { id: "16", label: "medium (16-sided)" },
];

export default function SimpleMaleView({
  build = (d) => buildSimpleMale({ seg: d === "16" ? 16 : 12 }),
  title = "Base male, one mesh",
  height = 1.6,
  details = SIMPLE_DETAILS,
  defaultDetail = "12",
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cellRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [view, setView] = useState<View>("shaded");
  const [seg, setSeg] = useState<string>(defaultDetail);
  const [tris, setTris] = useState(0);
  const st = useRef({ offset: 0, view: "shaded" as View, drag: null as null | number });
  const model = useRef<{ scene: THREE.Scene; root: THREE.Group; shaded: THREE.Mesh; sil: THREE.Mesh; wire: THREE.LineSegments } | null>(null);

  useEffect(() => {
    st.current.view = view;
  }, [view]);

  useEffect(() => {
    const g = build(seg);
    shadeBody(g, "#e2b294", 0.6);
    setTris(g.attributes.position.count / 3);
    const scene = new THREE.Scene();
    const root = new THREE.Group();
    const shaded = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true }));
    const sil = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: "#17161b" }));
    const wire = new THREE.LineSegments(new THREE.WireframeGeometry(g), new THREE.LineBasicMaterial({ color: "#3a1f16", transparent: true, opacity: 0.5 }));
    root.add(shaded, sil, wire);
    const sh = new THREE.Mesh(new THREE.CircleGeometry(0.21 * height, 16), new THREE.MeshBasicMaterial({ color: "#000", transparent: true, opacity: 0.15, depthWrite: false }));
    sh.rotation.x = -Math.PI / 2;
    sh.scale.y = 0.5;
    scene.add(sh, root);
    model.current = { scene, root, shaded, sil, wire };
    return () => {
      g.dispose();
      wire.geometry.dispose();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seg]);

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
      renderer.setClearColor(vw === "silhouette" ? "#a9a9ab" : "#9fa3a6");
      renderer.clear();
      const mdl = model.current;
      if (mdl) {
        mdl.shaded.visible = vw !== "silhouette";
        mdl.sil.visible = vw === "silhouette";
        mdl.wire.visible = vw === "wireframe";
        for (const v of VIEWS) {
          const el = cellRefs.current[v.id];
          if (!el) continue;
          const r = el.getBoundingClientRect();
          if (r.bottom < 0 || r.top > Hh || r.width < 2) continue;
          mdl.root.rotation.y = v.angle + st.current.offset;
          const aspect = r.width / r.height, hgt = height * 1.11;
          cam.top = hgt / 2;
          cam.bottom = -hgt / 2;
          cam.left = (-hgt / 2) * aspect;
          cam.right = (hgt / 2) * aspect;
          cam.position.set(0, height * 0.51, 6);
          cam.lookAt(0, height * 0.51, 0);
          cam.updateProjectionMatrix();
          const bottom = Hh - r.bottom;
          renderer.setViewport(r.left, bottom, r.width, r.height);
          renderer.setScissor(r.left, bottom, r.width, r.height);
          renderer.render(mdl.scene, cam);
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      renderer.dispose();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      className="sm-root"
      onPointerDown={(e) => (st.current.drag = e.clientX)}
      onPointerMove={(e) => {
        if (st.current.drag === null) return;
        st.current.offset += (e.clientX - st.current.drag) * 0.012;
        st.current.drag = e.clientX;
      }}
      onPointerUp={() => (st.current.drag = null)}
      onPointerLeave={() => (st.current.drag = null)}
    >
      <canvas ref={canvasRef} className="sm-canvas" />
      <header className="sm-head">
        <h1>{title}</h1>
        <p>
          Every part shares vertices: the arms grow out of the shoulders, the legs out of the hips. {tris} triangles.
          Drag to turn all four views.
        </p>
        <div className="sm-controls">
          {(["shaded", "silhouette", "wireframe"] as View[]).map((v) => (
            <button key={v} className={view === v ? "on" : ""} onClick={() => setView(v)}>{v}</button>
          ))}
          <span className="sep" />
          {details.map((d) => (
            <button key={d.id} className={seg === d.id ? "on" : ""} onClick={() => setSeg(d.id)}>{d.label}</button>
          ))}
          <span className="sep" />
          <button onClick={() => (st.current.offset = 0)}>reset turn</button>
        </div>
      </header>
      <div className="sm-grid">
        {VIEWS.map((v) => (
          <div key={v.id} className="sm-cell">
            <div ref={(el) => { cellRefs.current[v.id] = el; }} className="sm-stage" />
            <div className="sm-label">{v.label}</div>
          </div>
        ))}
      </div>
      <style>{`
        .sm-root{position:relative;min-height:100dvh;color:#1c1a1f;font-family:var(--font-chivo-mono),ui-monospace,monospace;padding:16px max(16px,3vw) 32px;touch-action:pan-y;user-select:none}
        .sm-canvas{position:fixed;inset:0;width:100vw;height:100vh;z-index:0;display:block;pointer-events:none}
        .sm-head,.sm-grid{position:relative;z-index:1}
        .sm-head h1{font-size:clamp(24px,3vw,36px);line-height:1.1;margin:4px 0 6px}
        .sm-head p{max-width:72ch;font-size:14px;margin:0 0 12px}
        .sm-controls{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
        .sm-controls button{background:#ffffffaa;border:1px solid #00000022;color:inherit;padding:6px 10px;border-radius:999px;font:inherit;font-size:13px;cursor:pointer;min-height:34px}
        .sm-controls button.on{background:#6b2a22;color:#fff;border-color:#6b2a22}
        .sm-controls .sep{width:8px}
        .sm-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin-top:16px}
        @media(max-width:700px){.sm-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
        .sm-cell{border:1px solid #00000018;border-radius:10px;overflow:hidden}
        .sm-stage{aspect-ratio:9/16;width:100%}
        .sm-label{padding:6px 10px 8px;font-size:13px;background:#ffffff99}
      `}</style>
    </div>
  );
}
