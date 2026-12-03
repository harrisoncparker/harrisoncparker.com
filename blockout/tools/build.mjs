// Evaluate a Forma-Pipe script (params + body) and export every part whose name starts
// with "p_" as its own OBJ, plus Forma's invariants (eval stats) and 4-view previews.
//
// Usage: node tools/build.mjs <params.forma> <script.forma> <outDir> [previewName]
// Writes: <outDir>/parts/<part>.obj, <outDir>/eval.json, <outDir>/<previewName>_forma_<part>.png (optional)
import { loadForma } from "forma-3d";
import fs from "node:fs";
import path from "node:path";

const [paramsFile, scriptFile, outDir, previewName] = process.argv.slice(2);
if (!paramsFile || !scriptFile || !outDir) {
  console.error("usage: node tools/build.mjs params.forma script.forma outDir [previewName]");
  process.exit(2);
}
const code = fs.readFileSync(paramsFile, "utf8") + "\n" + fs.readFileSync(scriptFile, "utf8");
const engine = await loadForma();
const s = engine.createSession();
const obs = s.eval(code, { strict: true });
if (!obs.ok) {
  console.error(obs.text);
  process.exit(1);
}
const parts = Object.keys(obs.parts).filter((p) => p.startsWith("p_")).sort();
fs.mkdirSync(path.join(outDir, "parts"), { recursive: true });
const stats = { forma_observation: obs.text, parts: {} };
for (const p of parts) {
  fs.writeFileSync(path.join(outDir, "parts", `${p}.obj`), s.exportBytes("obj", { part: p }));
  stats.parts[p] = s.invariants(p);
}
if (previewName) {
  // Forma's own 4-view studio render (orthographic, auto-framed per view). Visual check only.
  const big = parts.find((p) => p === "p_chest") || parts[0];
  fs.writeFileSync(path.join(outDir, `${previewName}_forma_${big}.png`), s.exportBytes("png", { part: big, size: 768 }));
}
fs.writeFileSync(path.join(outDir, "eval.json"), JSON.stringify(stats, null, 1));
const bad = Object.entries(stats.parts).filter(([, v]) => !v.watertight || v.non_manifold_edges > 0);
console.log(`parts=${parts.length} bad=${bad.length}`);
s.free();
