// Standalone entry: bundles the /characters generator into one script for a static page.
import { createRoot } from "react-dom/client";
import Generator from "../../src/app/characters/Generator";

createRoot(document.getElementById("root")!).render(<Generator assetBase="face/" />);
