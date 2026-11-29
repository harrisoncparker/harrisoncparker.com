// Standalone entry for the masculine base viewer.
import { createRoot } from "react-dom/client";
import SimpleMaleView from "../../src/app/characters/base/SimpleMaleView";
import { buildMasculine, Detail } from "../../src/app/characters/base/masculine";

const DETAILS = [
  { id: "medium", label: "medium" },
  { id: "high", label: "high" },
  { id: "ultra", label: "very high" },
];

createRoot(document.getElementById("root")!).render(
  <SimpleMaleView build={(d) => buildMasculine(d as Detail)} title="Masculine base, one mesh" height={1.8} details={DETAILS} defaultDetail="high" />
);
