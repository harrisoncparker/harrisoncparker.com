"use client";
import SimpleMaleView from "../SimpleMaleView";
import { buildMasculine } from "../masculine";

export default function Page() {
  return <SimpleMaleView build={buildMasculine} title="Masculine base, one mesh" height={1.8} defaultSeg={16} />;
}
