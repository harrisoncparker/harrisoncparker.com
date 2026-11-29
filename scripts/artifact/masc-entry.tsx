// Standalone entry for the masculine base viewer.
import { createRoot } from "react-dom/client";
import SimpleMaleView from "../../src/app/characters/base/SimpleMaleView";
import { buildMasculine } from "../../src/app/characters/base/masculine";

createRoot(document.getElementById("root")!).render(<SimpleMaleView build={buildMasculine} title="Masculine base, one mesh" height={1.8} defaultSeg={16} />);
