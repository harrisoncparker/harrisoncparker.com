// Standalone entry for the base-human gallery.
import { createRoot } from "react-dom/client";
import HumanGallery from "../../src/app/characters/base/HumanGallery";

createRoot(document.getElementById("root")!).render(<HumanGallery assetDir="base-meshes/" />);
