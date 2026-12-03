// Forma's own 4-view studio preview of the whole figure (for looking only, never measured).
// The WASM build cannot load() files, so the preview unions all p_* parts with add() inside Forma.
// Usage: node tools/preview.mjs params.forma body.forma head.forma out.png
import { loadForma } from "forma-3d";
import fs from "node:fs";
const [pf, bf, hf, out] = process.argv.slice(2);
const code = [pf, bf, hf].map((f) => fs.readFileSync(f, "utf8")).join("\n");
const s = (await loadForma()).createSession();
let obs = s.eval(code, { strict: true });
if (!obs.ok) { console.error(obs.text); process.exit(1); }
const parts = Object.keys(obs.parts).filter((p) => p.startsWith("p_")).sort();
// add parts one at a time; strict mode rolls back any union that breaks the solid (logged)
s.eval(`preview = ${parts.includes("p_chest") ? "p_chest" : parts[0]}`, { strict: true });
const skipped = [];
for (const p of parts) {
  if (p === "p_chest") continue;
  try {
    const r = s.eval(`preview = preview | add(${p})`, { strict: true });
    if (!r.ok) skipped.push(p);
  } catch (e) {
    skipped.push(p); // strict mode already rolled the union back
  }
}
fs.writeFileSync(out, s.exportBytes("png", { part: "preview", size: 1024 }));
console.log(skipped.length ? `preview skipped (union failed): ${skipped.join(", ")}` : "preview ok");
