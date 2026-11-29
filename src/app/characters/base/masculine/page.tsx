"use client";
import SimpleMaleView from "../SimpleMaleView";
import { buildMasculine, Detail } from "../masculine";

const DETAILS = [
  { id: "medium", label: "medium" },
  { id: "high", label: "high" },
  { id: "ultra", label: "very high" },
];

export default function Page() {
  return <SimpleMaleView build={(d) => buildMasculine(d as Detail)} title="Masculine base, one mesh" height={1.8} details={DETAILS} defaultDetail="high" />;
}
