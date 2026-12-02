// Standalone entry for the base-human gallery. The base meshes are inlined
// (esbuild --loader:.glb=base64) because the static host does not serve .glb.
import { createRoot } from "react-dom/client";
import HumanGallery from "../../src/app/characters/base/HumanGallery";
import maleHigh from "../../public/characters/base-meshes/male-high.glb";
import maleMedium from "../../public/characters/base-meshes/male-medium.glb";
import femaleHigh from "../../public/characters/base-meshes/female-high.glb";
import femaleMedium from "../../public/characters/base-meshes/female-medium.glb";

const data = (b64: string) => `data:model/gltf-binary;base64,${b64}`;
const assets = {
  "male-high": data(maleHigh),
  "male-medium": data(maleMedium),
  "female-high": data(femaleHigh),
  "female-medium": data(femaleMedium),
};

createRoot(document.getElementById("root")!).render(<HumanGallery assetDir={assets} />);
